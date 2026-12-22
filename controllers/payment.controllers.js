const { ObjectId } = require("mongodb");
const { getStripeClient } = require("../config/stripe");
const { getPaymentCollection, PAYMENT_STATUSES } = require("../models/payment.models");
const {
  getBookingCollection,
  BOOKING_STATUSES,
} = require("../models/booking.models");
const { ROLES } = require("../utils/constants");
const {
  NOTIFICATION_TYPES,
  dispatchNotification,
} = require("../utils/notifications");

const buildPaymentScopeFilter = (user, baseFilter = {}) => {
  if (user.role === ROLES.ADMIN) {
    return { ...baseFilter };
  }
  if (user.role === ROLES.BRANCH) {
    return {
      ...baseFilter,
      branchId: user.branchId || "__unassigned_branch__",
    };
  }
  return { ...baseFilter, userId: user.userId };
};

const createCheckoutSession = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const paymentCollection = getPaymentCollection(db);
    const stripe = getStripeClient(req);

    const { bookingId } = req.body;
    const currency = (
      req.body.currency ||
      process.env.STRIPE_CURRENCY ||
      "usd"
    ).toLowerCase();

    const booking = await bookingCollection.findOne({
      _id: new ObjectId(bookingId),
    });

    if (!booking) {
      return res.status(404).send({
        success: false,
        message: "Booking not found",
      });
    }

    if (
      req.user.role === ROLES.CUSTOMER &&
      booking.userId !== req.user.userId
    ) {
      return res.status(403).send({
        success: false,
        message: "You can only pay for your own booking",
      });
    }

    const currentBookingStatus = booking.bookingStatus || booking.status;
    if (
      currentBookingStatus === BOOKING_STATUSES.CANCELLED ||
      currentBookingStatus === BOOKING_STATUSES.COMPLETED
    ) {
      return res.status(400).send({
        success: false,
        message: `Cannot create checkout for a ${currentBookingStatus} booking`,
      });
    }

    if (booking.paymentStatus === PAYMENT_STATUSES.PAID) {
      return res.status(409).send({
        success: false,
        message: "Booking has already been paid",
      });
    }

    const existingPaid = await paymentCollection.findOne({
      bookingId,
      status: PAYMENT_STATUSES.PAID,
    });
    if (existingPaid) {
      return res.status(409).send({
        success: false,
        message: "Booking has already been paid",
      });
    }

    const serverAmount = Number(booking.price);
    if (!Number.isFinite(serverAmount) || serverAmount <= 0) {
      return res.status(400).send({
        success: false,
        message: "Booking does not have a valid payable amount",
      });
    }

    const clientBaseUrl = process.env.CLIENT_URL || "http://localhost:3000";
    const successUrl =
      req.body.successUrl ||
      `${clientBaseUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl =
      req.body.cancelUrl ||
      `${clientBaseUrl}/payment/cancel?bookingId=${bookingId}`;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      allowed_payment_method_types: ["card"],
      customer_email: req.user.email,
      line_items: [
        {
          price_data: {
            currency,
            product_data: {
              name: booking.serviceName || "Car Wash Service",
              description: booking.branchName
                ? `${booking.branchName} (${booking.bookingDate} ${booking.bookingTime})`
                : undefined,
            },
            unit_amount: Math.round(serverAmount * 100),
          },
          quantity: 1,
        },
      ],
      metadata: {
        bookingId,
        userId: booking.userId,
        branchId: booking.branchId || "",
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    });

    const now = new Date();
    const paymentDoc = {
      bookingId,
      userId: booking.userId,
      branchId: booking.branchId || null,
      amount: serverAmount,
      currency,
      paymentMethod: "card",
      transactionId: session.payment_intent || null,
      checkoutSessionId: session.id,
      status: PAYMENT_STATUSES.PENDING,
      paidAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await paymentCollection.deleteMany({
      bookingId,
      paymentMethod: "manual",
      status: PAYMENT_STATUSES.PENDING,
      checkoutSessionId: null,
    });

    const result = await paymentCollection.insertOne(paymentDoc);

    res.status(201).send({
      success: true,
      message: "Checkout session created successfully",
      data: {
        paymentId: result.insertedId,
        checkoutSessionId: session.id,
        checkoutUrl: session.url,
        amount: serverAmount,
        currency,
      },
    });
  } catch (error) {
    next(error);
  }
};

const applyPaidPaymentEffects = async ({
  app,
  db,
  payment,
  transactionId = null,
  stripeEventId = null,
  changedBy = "stripe_webhook",
  role = "system",
  note = "Payment verified via Stripe webhook",
  onlyIfPending = false,
}) => {
  const paymentCollection = getPaymentCollection(db);
  const bookingCollection = getBookingCollection(db);
  const now = new Date();

  const paymentFilter = onlyIfPending
    ? { _id: payment._id, status: PAYMENT_STATUSES.PENDING }
    : { _id: payment._id };

  const updatedPayment = await paymentCollection.findOneAndUpdate(
    paymentFilter,
    {
      $set: {
        status: PAYMENT_STATUSES.PAID,
        transactionId: transactionId || payment.transactionId || null,
        ...(stripeEventId && { stripeEventId }),
        paidAt: payment.paidAt || now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" },
  );

  if (!updatedPayment) {
    const currentPayment = await paymentCollection.findOne({ _id: payment._id });
    const currentBooking = ObjectId.isValid(payment.bookingId)
      ? await bookingCollection.findOne({ _id: new ObjectId(payment.bookingId) })
      : null;
    return {
      payment: currentPayment || payment,
      booking: currentBooking,
      alreadyProcessed: true,
    };
  }

  let updatedBooking = null;
  if (ObjectId.isValid(payment.bookingId)) {
    const booking = await bookingCollection.findOne({
      _id: new ObjectId(payment.bookingId),
    });
    if (booking) {
      const currentBookingStatus = booking.bookingStatus || booking.status;
      const shouldConfirm =
        currentBookingStatus === BOOKING_STATUSES.PENDING_PAYMENT ||
        currentBookingStatus === "pending";

      const nextHistory = shouldConfirm
        ? [
            ...(booking.statusHistory || []),
            {
              status: BOOKING_STATUSES.CONFIRMED,
              changedBy,
              role,
              note,
              changedAt: now,
            },
          ]
        : booking.statusHistory || [];

      updatedBooking = await bookingCollection.findOneAndUpdate(
        { _id: booking._id },
        {
          $set: {
            paymentStatus: PAYMENT_STATUSES.PAID,
            ...(shouldConfirm && {
              bookingStatus: BOOKING_STATUSES.CONFIRMED,
              status: BOOKING_STATUSES.CONFIRMED,
            }),
            statusHistory: nextHistory,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );

      await dispatchNotification({
        app,
        db,
        userId: payment.userId,
        type: NOTIFICATION_TYPES.PAYMENT_SUCCESS,
        context: {
          bookingId: payment.bookingId,
          paymentId: payment._id.toString(),
          amount: payment.amount,
          serviceName: booking.serviceName,
          branchName: booking.branchName,
          bookingDate: booking.bookingDate,
          bookingTime: booking.bookingTime,
        },
      });

      if (shouldConfirm) {
        await dispatchNotification({
          app,
          db,
          userId: payment.userId,
          type: NOTIFICATION_TYPES.BOOKING_CONFIRMATION,
          context: {
            bookingId: payment.bookingId,
            serviceName: booking.serviceName,
            branchName: booking.branchName,
            bookingDate: booking.bookingDate,
            bookingTime: booking.bookingTime,
          },
        });
      }
    }
  }

  return { payment: updatedPayment, booking: updatedBooking };
};

const applyFailedPaymentEffects = async ({
  app,
  db,
  payment,
  failureReason = "Payment failed",
  stripeEventId = null,
  onlyIfPending = false,
}) => {
  const paymentCollection = getPaymentCollection(db);
  const bookingCollection = getBookingCollection(db);
  const now = new Date();

  const paymentFilter = onlyIfPending
    ? { _id: payment._id, status: PAYMENT_STATUSES.PENDING }
    : { _id: payment._id };

  const updatedPayment = await paymentCollection.findOneAndUpdate(
    paymentFilter,
    {
      $set: {
        status: PAYMENT_STATUSES.FAILED,
        failureReason,
        ...(stripeEventId && { stripeEventId }),
        updatedAt: now,
      },
    },
    { returnDocument: "after" },
  );

  if (!updatedPayment) {
    const currentPayment = await paymentCollection.findOne({ _id: payment._id });
    const currentBooking = ObjectId.isValid(payment.bookingId)
      ? await bookingCollection.findOne({ _id: new ObjectId(payment.bookingId) })
      : null;
    return {
      payment: currentPayment || payment,
      booking: currentBooking,
      alreadyProcessed: true,
    };
  }

  let updatedBooking = null;
  if (ObjectId.isValid(payment.bookingId)) {
    const booking = await bookingCollection.findOne({
      _id: new ObjectId(payment.bookingId),
    });
    if (booking && booking.paymentStatus !== PAYMENT_STATUSES.PAID) {
      updatedBooking = await bookingCollection.findOneAndUpdate(
        { _id: booking._id },
        {
          $set: {
            paymentStatus: PAYMENT_STATUSES.FAILED,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );
    }

    await dispatchNotification({
      app,
      db,
      userId: payment.userId,
      type: NOTIFICATION_TYPES.PAYMENT_FAILURE,
      context: {
        bookingId: payment.bookingId,
        paymentId: payment._id.toString(),
        serviceName: booking?.serviceName,
      },
    });
  }

  return { payment: updatedPayment, booking: updatedBooking };
};

const handleStripeWebhook = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const paymentCollection = getPaymentCollection(db);
    const stripe = getStripeClient(req);

    const signature = req.headers["stripe-signature"];
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!signature || !webhookSecret) {
      return res.status(400).send({
        success: false,
        message: "Missing Stripe webhook signature or secret",
      });
    }

    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
    } catch (err) {
      return res.status(400).send({
        success: false,
        message: `Webhook signature verification failed: ${err.message}`,
      });
    }

    // Prevent duplicate webhook event processing
    const alreadyProcessed = await paymentCollection.findOne({
      stripeEventId: event.id,
    });
    if (alreadyProcessed) {
      return res.status(200).send({ received: true, duplicate: true });
    }

    const now = new Date();
    const obj = event.data?.object || {};

    if (event.type === "checkout.session.completed") {
      if (obj.payment_status && obj.payment_status !== "paid") {
        return res.status(200).send({ received: true, ignored: true });
      }

      const payment = await paymentCollection.findOne({
        checkoutSessionId: obj.id,
      });

      if (!payment) {
        return res.status(200).send({ received: true, unmatched: true });
      }

      if (payment.status === PAYMENT_STATUSES.PAID) {
        return res.status(200).send({ received: true, duplicate: true });
      }

      // Guard against another checkout session already paying the same booking
      const otherPaidForBooking = await paymentCollection.findOne({
        bookingId: payment.bookingId,
        status: PAYMENT_STATUSES.PAID,
        _id: { $ne: payment._id },
      });
      if (otherPaidForBooking) {
        await paymentCollection.updateOne(
          { _id: payment._id, status: PAYMENT_STATUSES.PENDING },
          {
            $set: {
              status: PAYMENT_STATUSES.FAILED,
              failureReason: "Duplicate payment attempt for already-paid booking",
              stripeEventId: event.id,
              updatedAt: now,
            },
          },
        );
        return res.status(200).send({ received: true, duplicateBookingPayment: true });
      }

      await applyPaidPaymentEffects({
        app: req.app,
        db,
        payment,
        transactionId: obj.payment_intent || null,
        stripeEventId: event.id,
        onlyIfPending: true,
      });
    } else if (
      event.type === "checkout.session.expired" ||
      event.type === "checkout.session.async_payment_failed" ||
      event.type === "payment_intent.payment_failed"
    ) {
      const payment =
        event.type === "payment_intent.payment_failed"
          ? await paymentCollection.findOne({ transactionId: obj.id })
          : await paymentCollection.findOne({ checkoutSessionId: obj.id });

      if (payment && payment.status === PAYMENT_STATUSES.PENDING) {
        const failureReason =
          obj.last_payment_error?.message ||
          (event.type === "checkout.session.expired"
            ? "Checkout session expired"
            : "Payment failed");

        await applyFailedPaymentEffects({
          app: req.app,
          db,
          payment,
          failureReason,
          stripeEventId: event.id,
          onlyIfPending: true,
        });
      }
    }

    return res.status(200).send({ received: true });
  } catch (error) {
    next(error);
  }
};

const verifyCheckoutSession = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const paymentCollection = getPaymentCollection(db);
    const bookingCollection = getBookingCollection(db);
    const stripe = getStripeClient(req);

    const sessionId = (req.body.sessionId || req.body.checkoutSessionId).trim();
    const payment = await paymentCollection.findOne({
      checkoutSessionId: sessionId,
    });

    if (!payment) {
      return res.status(404).send({
        success: false,
        message: "Payment session not found",
      });
    }

    if (
      req.user.role === ROLES.CUSTOMER &&
      payment.userId !== req.user.userId
    ) {
      return res.status(403).send({
        success: false,
        message: "Access forbidden. You can only verify your own payment.",
      });
    }

    if (payment.status === PAYMENT_STATUSES.PAID) {
      const booking = ObjectId.isValid(payment.bookingId)
        ? await bookingCollection.findOne({ _id: new ObjectId(payment.bookingId) })
        : null;
      return res.status(200).send({
        success: true,
        message: "Payment already verified",
        data: { payment, booking },
      });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (session.payment_status === "paid") {
      const otherPaid = await paymentCollection.findOne({
        bookingId: payment.bookingId,
        status: PAYMENT_STATUSES.PAID,
        _id: { $ne: payment._id },
      });
      if (otherPaid) {
        return res.status(409).send({
          success: false,
          message: "Booking has already been paid",
        });
      }

      const result = await applyPaidPaymentEffects({
        app: req.app,
        db,
        payment,
        transactionId: session.payment_intent || null,
        changedBy: req.user.userId,
        role: req.user.role,
        note: "Payment verified via Stripe Checkout session",
        onlyIfPending: true,
      });

      return res.status(200).send({
        success: true,
        message: "Payment verified successfully",
        data: result,
      });
    }

    if (session.status === "expired") {
      const result = await applyFailedPaymentEffects({
        app: req.app,
        db,
        payment,
        failureReason: "Checkout session expired",
        onlyIfPending: true,
      });

      return res.status(200).send({
        success: true,
        message: "Checkout session expired",
        data: result,
      });
    }

    return res.status(200).send({
      success: true,
      message: "Payment is still pending",
      data: { payment, stripePaymentStatus: session.payment_status },
    });
  } catch (error) {
    next(error);
  }
};

const updatePaymentStatus = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const paymentCollection = getPaymentCollection(db);
    const bookingCollection = getBookingCollection(db);
    const { id } = req.params;
    const nextStatus = req.body.status ?? req.body.paymentStatus;
    const note = req.body.note ? req.body.note.trim() : "";

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid payment ID",
      });
    }

    const payment = await paymentCollection.findOne({ _id: new ObjectId(id) });
    if (!payment) {
      return res.status(404).send({
        success: false,
        message: "Payment not found",
      });
    }

    if (nextStatus === PAYMENT_STATUSES.PAID) {
      const otherPaid = await paymentCollection.findOne({
        bookingId: payment.bookingId,
        status: PAYMENT_STATUSES.PAID,
        _id: { $ne: payment._id },
      });
      if (otherPaid) {
        return res.status(409).send({
          success: false,
          message: "Booking already has another paid payment record",
        });
      }

      const result = await applyPaidPaymentEffects({
        app: req.app,
        db,
        payment,
        changedBy: req.user.userId,
        role: req.user.role,
        note: note || "Payment marked paid by admin",
      });

      return res.status(200).send({
        success: true,
        message: "Payment status updated to paid",
        data: result,
      });
    }

    if (nextStatus === PAYMENT_STATUSES.FAILED) {
      const result = await applyFailedPaymentEffects({
        app: req.app,
        db,
        payment,
        failureReason: note || "Marked failed by admin",
      });

      return res.status(200).send({
        success: true,
        message: "Payment status updated to failed",
        data: result,
      });
    }

    const now = new Date();
    if (nextStatus === PAYMENT_STATUSES.REFUNDED) {
      const updatedPayment = await paymentCollection.findOneAndUpdate(
        { _id: payment._id },
        {
          $set: {
            status: PAYMENT_STATUSES.REFUNDED,
            refundAmount: payment.refundAmount ?? payment.amount,
            refundReason: note || payment.refundReason || "",
            refundedBy: req.user.userId,
            refundedAt: payment.refundedAt || now,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );

      let updatedBooking = null;
      if (ObjectId.isValid(payment.bookingId)) {
        updatedBooking = await bookingCollection.findOneAndUpdate(
          { _id: new ObjectId(payment.bookingId) },
          { $set: { paymentStatus: PAYMENT_STATUSES.REFUNDED, updatedAt: now } },
          { returnDocument: "after" },
        );
      }

      return res.status(200).send({
        success: true,
        message: "Payment status updated to refunded",
        data: { payment: updatedPayment, booking: updatedBooking },
      });
    }

    const updatedPayment = await paymentCollection.findOneAndUpdate(
      { _id: payment._id },
      { $set: { status: nextStatus, updatedAt: now } },
      { returnDocument: "after" },
    );

    let updatedBooking = null;
    if (ObjectId.isValid(payment.bookingId)) {
      updatedBooking = await bookingCollection.findOneAndUpdate(
        { _id: new ObjectId(payment.bookingId) },
        { $set: { paymentStatus: nextStatus, updatedAt: now } },
        { returnDocument: "after" },
      );
    }

    return res.status(200).send({
      success: true,
      message: `Payment status updated to ${nextStatus}`,
      data: { payment: updatedPayment, booking: updatedBooking },
    });
  } catch (error) {
    next(error);
  }
};

const syncPendingStripePayments = async ({ app, db, filter = {} }) => {
  if (!app?.locals?.stripe && !(process.env.STRIPE_SECRET_KEY || "").trim()) {
    return;
  }

  let stripe;
  try {
    stripe = getStripeClient({ app });
  } catch {
    return;
  }

  if (typeof stripe?.checkout?.sessions?.retrieve !== "function") {
    return;
  }

  const paymentCollection = getPaymentCollection(db);
  const pendingFilter = {
    ...filter,
    status: PAYMENT_STATUSES.PENDING,
  };

  const pendingPayments = await paymentCollection
    .find(pendingFilter)
    .sort({ createdAt: -1 })
    .limit(10)
    .toArray();

  for (const payment of pendingPayments) {
    if (!payment.checkoutSessionId) continue;

    try {
      const session = await stripe.checkout.sessions.retrieve(
        payment.checkoutSessionId,
      );
      if (session.payment_status === "paid") {
        const otherPaid = await paymentCollection.findOne({
          bookingId: payment.bookingId,
          status: PAYMENT_STATUSES.PAID,
          _id: { $ne: payment._id },
        });
        if (otherPaid) {
          await paymentCollection.updateOne(
            { _id: payment._id, status: PAYMENT_STATUSES.PENDING },
            {
              $set: {
                status: PAYMENT_STATUSES.FAILED,
                failureReason: "Duplicate payment attempt for already-paid booking",
                updatedAt: new Date(),
              },
            },
          );
          continue;
        }

        await applyPaidPaymentEffects({
          app,
          db,
          payment,
          transactionId: session.payment_intent || null,
          changedBy: "stripe_sync",
          role: "system",
          note: "Payment verified via Stripe Checkout session sync",
          onlyIfPending: true,
        });
      } else if (session.status === "expired") {
        await applyFailedPaymentEffects({
          app,
          db,
          payment,
          failureReason: "Checkout session expired",
          onlyIfPending: true,
        });
      }
    } catch {
      // Never fail read endpoints if a Stripe session lookup errors
    }
  }
};

const backfillBookingPayments = async ({ db, filter = {} }) => {
  const bookingCollection = getBookingCollection(db);
  const paymentCollection = getPaymentCollection(db);

  const bookingFilter = {
    ...(filter.userId && { userId: filter.userId }),
    ...(filter.branchId && { branchId: filter.branchId }),
    ...(filter.bookingId &&
      ObjectId.isValid(filter.bookingId) && {
        _id: new ObjectId(filter.bookingId),
      }),
    paymentStatus: {
      $in: [
        PAYMENT_STATUSES.PENDING,
        PAYMENT_STATUSES.PAID,
        PAYMENT_STATUSES.FAILED,
        PAYMENT_STATUSES.REFUNDED,
      ],
    },
  };

  const bookings = await bookingCollection.find(bookingFilter).toArray();
  const currency = (process.env.STRIPE_CURRENCY || "usd").toLowerCase();

  for (const booking of bookings) {
    const bookingId = booking._id.toString();
    const existing = await paymentCollection.findOne({ bookingId });
    const now = new Date();
    const eventTime = booking.updatedAt || booking.createdAt || now;

    if (!existing) {
      const status = booking.paymentStatus;
      const amount = Number(booking.price) || 0;
      const doc = {
        bookingId,
        userId: booking.userId,
        branchId: booking.branchId || null,
        amount,
        currency,
        paymentMethod: "manual",
        transactionId: null,
        checkoutSessionId: null,
        status,
        paidAt: status === PAYMENT_STATUSES.PAID ? eventTime : null,
        ...(status === PAYMENT_STATUSES.REFUNDED && {
          refundAmount: amount,
          refundedAt: eventTime,
        }),
        createdAt: booking.createdAt || now,
        updatedAt: eventTime,
      };
      try {
        await paymentCollection.insertOne(doc);
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    } else if (
      booking.paymentStatus === PAYMENT_STATUSES.PAID &&
      existing.status === PAYMENT_STATUSES.PENDING
    ) {
      await paymentCollection.updateOne(
        { _id: existing._id },
        {
          $set: {
            status: PAYMENT_STATUSES.PAID,
            paidAt: existing.paidAt || eventTime,
            updatedAt: now,
          },
        },
      );
    }
  }
};

const syncBookingPaymentRecord = async ({
  app,
  db,
  booking,
  nextStatus,
  user,
  note = "",
}) => {
  const bookingCollection = getBookingCollection(db);
  const paymentCollection = getPaymentCollection(db);
  const bookingId = booking._id.toString();
  const now = new Date();

  let payment = await paymentCollection.findOne({ bookingId });

  if (
    !payment &&
    [
      PAYMENT_STATUSES.PAID,
      PAYMENT_STATUSES.FAILED,
      PAYMENT_STATUSES.REFUNDED,
    ].includes(nextStatus)
  ) {
    const insertDoc = {
      bookingId,
      userId: booking.userId,
      branchId: booking.branchId || null,
      amount: Number(booking.price) || 0,
      currency: (process.env.STRIPE_CURRENCY || "usd").toLowerCase(),
      paymentMethod: "manual",
      transactionId: null,
      checkoutSessionId: null,
      status: PAYMENT_STATUSES.PENDING,
      paidAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const inserted = await paymentCollection.insertOne(insertDoc);
    payment = { _id: inserted.insertedId, ...insertDoc };
  }

  if (payment) {
    if (nextStatus === PAYMENT_STATUSES.PAID) {
      const result = await applyPaidPaymentEffects({
        app,
        db,
        payment,
        changedBy: user.userId,
        role: user.role,
        note: note || `Payment marked paid by ${user.role}`,
      });
      return result.booking;
    }

    if (nextStatus === PAYMENT_STATUSES.FAILED) {
      const result = await applyFailedPaymentEffects({
        app,
        db,
        payment,
        failureReason: note || `Marked failed by ${user.role}`,
      });
      return result.booking;
    }

    await paymentCollection.updateOne(
      { _id: payment._id },
      {
        $set: {
          status: nextStatus,
          ...(nextStatus === PAYMENT_STATUSES.REFUNDED && {
            refundAmount: payment.refundAmount ?? payment.amount,
            refundReason: note || payment.refundReason || "",
            refundedBy: user.userId,
            refundedAt: payment.refundedAt || now,
          }),
          updatedAt: now,
        },
      },
    );
  }

  return bookingCollection.findOneAndUpdate(
    { _id: booking._id },
    { $set: { paymentStatus: nextStatus, updatedAt: now } },
    { returnDocument: "after" },
  );
};

const updateBookingPaymentStatus = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const { id } = req.params;
    const nextStatus = req.body.status ?? req.body.paymentStatus;
    const note = req.body.note ? req.body.note.trim() : "";

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const scopeFilter =
      req.user.role === ROLES.ADMIN
        ? { _id: new ObjectId(id) }
        : { _id: new ObjectId(id), branchId: req.user.branchId || "__unassigned__" };

    const booking = await bookingCollection.findOne(scopeFilter);
    if (!booking) {
      return res.status(404).send({
        success: false,
        message: "Booking not found",
      });
    }

    const updatedBooking = await syncBookingPaymentRecord({
      app: req.app,
      db,
      booking,
      nextStatus,
      user: req.user,
      note,
    });

    return res.status(200).send({
      success: true,
      message: `Booking payment status updated to ${nextStatus}`,
      data: updatedBooking,
    });
  } catch (error) {
    next(error);
  }
};

const getPayments = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const paymentCollection = getPaymentCollection(db);

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const { status, bookingId, startDate, endDate } = req.query;
    const branchIdFilter =
      req.user.role === ROLES.ADMIN ? req.query.branchId : undefined;
    const userIdFilter =
      req.user.role === ROLES.ADMIN ? req.query.userId : undefined;

    const filter = buildPaymentScopeFilter(req.user, {
      ...(branchIdFilter && { branchId: branchIdFilter }),
      ...(userIdFilter && { userId: userIdFilter }),
      ...(status && { status }),
      ...(bookingId && { bookingId }),
      ...(startDate || endDate
        ? {
            createdAt: {
              ...(startDate && { $gte: new Date(startDate) }),
              ...(endDate && {
                $lt: new Date(
                  new Date(endDate).setDate(new Date(endDate).getDate() + 1),
                ),
              }),
            },
          }
        : {}),
    });

    const scopeSyncFilter = buildPaymentScopeFilter(req.user, {
      ...(branchIdFilter && { branchId: branchIdFilter }),
      ...(userIdFilter && { userId: userIdFilter }),
      ...(bookingId && { bookingId }),
    });

    await syncPendingStripePayments({
      app: req.app,
      db,
      filter: scopeSyncFilter,
    });
    await backfillBookingPayments({ db, filter: scopeSyncFilter });

    const totalPayments = await paymentCollection.countDocuments(filter);
    const totalPages = Math.ceil(totalPayments / limit);
    const payments = await paymentCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    res.status(200).send({
      success: true,
      message: "Payments retrieved successfully",
      currentPage: page,
      totalPages,
      totalPayments,
      data: payments,
    });
  } catch (error) {
    next(error);
  }
};

const getPaymentById = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const paymentCollection = getPaymentCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid payment ID",
      });
    }

    const filter = buildPaymentScopeFilter(req.user, { _id: new ObjectId(id) });
    await syncPendingStripePayments({ app: req.app, db, filter });
    await backfillBookingPayments({ db, filter });
    const payment = await paymentCollection.findOne(filter);

    if (!payment) {
      return res.status(404).send({
        success: false,
        message: "Payment not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Payment retrieved successfully",
      data: payment,
    });
  } catch (error) {
    next(error);
  }
};

const refundPayment = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const paymentCollection = getPaymentCollection(db);
    const bookingCollection = getBookingCollection(db);
    const stripe = getStripeClient(req);
    const { id } = req.params;
    const { amount, reason } = req.body || {};

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid payment ID",
      });
    }

    const payment = await paymentCollection.findOne({ _id: new ObjectId(id) });
    if (!payment) {
      return res.status(404).send({
        success: false,
        message: "Payment not found",
      });
    }

    if (payment.status !== PAYMENT_STATUSES.PAID) {
      return res.status(400).send({
        success: false,
        message: `Only paid payments can be refunded (current status: ${payment.status})`,
      });
    }

    const refundAmount = amount !== undefined ? Number(amount) : payment.amount;
    if (refundAmount > payment.amount) {
      return res.status(400).send({
        success: false,
        message: "Refund amount cannot exceed original payment amount",
      });
    }

    if (!payment.transactionId) {
      return res.status(400).send({
        success: false,
        message: "Payment does not have a Stripe transactionId to refund",
      });
    }

    const refund = await stripe.refunds.create({
      payment_intent: payment.transactionId,
      amount: Math.round(refundAmount * 100),
      ...(reason && { metadata: { reason } }),
    });

    const now = new Date();
    const updatedPayment = await paymentCollection.findOneAndUpdate(
      { _id: payment._id },
      {
        $set: {
          status: PAYMENT_STATUSES.REFUNDED,
          refundId: refund.id,
          refundAmount,
          refundReason: reason ? reason.trim() : "",
          refundedBy: req.user.userId,
          refundedAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: "after" },
    );

    if (ObjectId.isValid(payment.bookingId)) {
      const booking = await bookingCollection.findOne({
        _id: new ObjectId(payment.bookingId),
      });
      if (booking) {
        const currentStatus = booking.bookingStatus || booking.status;
        const shouldCancel =
          currentStatus !== BOOKING_STATUSES.COMPLETED &&
          currentStatus !== BOOKING_STATUSES.CANCELLED;

        const nextHistory = shouldCancel
          ? [
              ...(booking.statusHistory || []),
              {
                status: BOOKING_STATUSES.CANCELLED,
                changedBy: req.user.userId,
                role: req.user.role,
                note: reason
                  ? `Refunded: ${reason.trim()}`
                  : "Booking cancelled due to refund",
                changedAt: now,
              },
            ]
          : booking.statusHistory || [];

        await bookingCollection.updateOne(
          { _id: booking._id },
          {
            $set: {
              paymentStatus: PAYMENT_STATUSES.REFUNDED,
              ...(shouldCancel && {
                bookingStatus: BOOKING_STATUSES.CANCELLED,
                status: BOOKING_STATUSES.CANCELLED,
                cancelledAt: now,
              }),
              statusHistory: nextHistory,
              updatedAt: now,
            },
          },
        );
      }
    }

    res.status(200).send({
      success: true,
      message: "Payment refunded successfully",
      data: updatedPayment,
    });
  } catch (error) {
    next(error);
  }
};

const getPaymentStats = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const paymentCollection = getPaymentCollection(db);

    const branchIdFilter =
      req.user.role === ROLES.ADMIN ? req.query.branchId : undefined;
    const filter = buildPaymentScopeFilter(req.user, {
      ...(branchIdFilter && { branchId: branchIdFilter }),
    });

    await syncPendingStripePayments({ app: req.app, db, filter });
    await backfillBookingPayments({ db, filter });

    const payments = await paymentCollection.find(filter).toArray();

    let paidPayments = 0;
    let pendingPayments = 0;
    let failedPayments = 0;
    let refundedPayments = 0;
    let totalVerifiedRevenue = 0;
    let totalRefundedAmount = 0;

    for (const p of payments) {
      if (p.status === PAYMENT_STATUSES.PAID) {
        paidPayments += 1;
        totalVerifiedRevenue += Number(p.amount) || 0;
      } else if (p.status === PAYMENT_STATUSES.PENDING) {
        pendingPayments += 1;
      } else if (p.status === PAYMENT_STATUSES.FAILED) {
        failedPayments += 1;
      } else if (p.status === PAYMENT_STATUSES.REFUNDED) {
        refundedPayments += 1;
        totalRefundedAmount += Number(p.refundAmount ?? p.amount) || 0;
      }
    }

    const totalPayments = payments.length;
    const averagePaymentAmount =
      paidPayments > 0 ? totalVerifiedRevenue / paidPayments : 0;

    res.status(200).send({
      success: true,
      message: "Payment statistics retrieved successfully",
      data: {
        totalPayments,
        paidPayments,
        pendingPayments,
        failedPayments,
        refundedPayments,
        totalVerifiedRevenue,
        totalRefundedAmount,
        netRevenue: totalVerifiedRevenue,
        averagePaymentAmount,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createCheckoutSession,
  handleStripeWebhook,
  verifyCheckoutSession,
  updatePaymentStatus,
  updateBookingPaymentStatus,
  syncPendingStripePayments,
  backfillBookingPayments,
  syncBookingPaymentRecord,
  getPayments,
  getPaymentById,
  refundPayment,
  getPaymentStats,
};

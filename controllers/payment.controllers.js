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
      payment_method_types: ["card"],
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

const handleStripeWebhook = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const paymentCollection = getPaymentCollection(db);
    const bookingCollection = getBookingCollection(db);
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
      });
      if (otherPaidForBooking) {
        await paymentCollection.updateOne(
          { _id: payment._id },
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

      await paymentCollection.updateOne(
        { _id: payment._id },
        {
          $set: {
            status: PAYMENT_STATUSES.PAID,
            transactionId: obj.payment_intent || payment.transactionId || null,
            stripeEventId: event.id,
            paidAt: now,
            updatedAt: now,
          },
        },
      );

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
                  changedBy: "stripe_webhook",
                  role: "system",
                  note: "Payment verified via Stripe webhook",
                  changedAt: now,
                },
              ]
            : booking.statusHistory || [];

          await bookingCollection.updateOne(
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
          );

          await dispatchNotification({
            app: req.app,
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
              app: req.app,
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

        await paymentCollection.updateOne(
          { _id: payment._id },
          {
            $set: {
              status: PAYMENT_STATUSES.FAILED,
              failureReason,
              stripeEventId: event.id,
              updatedAt: now,
            },
          },
        );

        if (ObjectId.isValid(payment.bookingId)) {
          const booking = await bookingCollection.findOne({
            _id: new ObjectId(payment.bookingId),
          });
          if (booking && booking.paymentStatus !== PAYMENT_STATUSES.PAID) {
            await bookingCollection.updateOne(
              { _id: booking._id },
              {
                $set: {
                  paymentStatus: PAYMENT_STATUSES.FAILED,
                  updatedAt: now,
                },
              },
            );
          }

          await dispatchNotification({
            app: req.app,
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
      }
    }

    return res.status(200).send({ received: true });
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
  getPayments,
  getPaymentById,
  refundPayment,
  getPaymentStats,
};

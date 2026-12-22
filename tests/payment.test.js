const test = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");
const Stripe = require("stripe");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-key";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret_123456789";

const { createApp } = require("../index");
const { InMemoryCollection, createInMemoryDb, requestJson } = require("./helpers");

const stripeHelper = new Stripe("sk_test_mock_key");

const createMockStripe = () => {
  let sessionCounter = 0;
  let refundCounter = 0;
  const createdSessions = [];
  const sessionStates = new Map();

  return {
    createdSessions,
    sessionStates,
    checkout: {
      sessions: {
        async create(params) {
          sessionCounter += 1;
          const id = `cs_test_${sessionCounter}`;
          const session = {
            id,
            url: `https://checkout.stripe.com/pay/${id}`,
            payment_intent: `pi_test_${sessionCounter}`,
            payment_status: "unpaid",
            status: "open",
            params,
          };
          createdSessions.push(session);
          sessionStates.set(id, session);
          return session;
        },
        async retrieve(id) {
          return sessionStates.get(id) || { id, payment_status: "unpaid", status: "open" };
        },
      },
    },
    refunds: {
      async create(params) {
        refundCounter += 1;
        return {
          id: `re_test_${refundCounter}`,
          status: "succeeded",
          ...params,
        };
      },
    },
    webhooks: {
      constructEvent(payload, sig, secret) {
        return stripeHelper.webhooks.constructEvent(payload, sig, secret);
      },
    },
  };
};

const signStripeWebhook = (eventObj) => {
  const payload = JSON.stringify(eventObj);
  const signature = stripeHelper.webhooks.generateTestHeaderString({
    payload,
    secret: process.env.STRIPE_WEBHOOK_SECRET,
  });
  return { payload, signature };
};

const setupPaymentTestEnv = async () => {
  const adminPassword = await bcrypt.hash("admin123", 10);
  const serviceId = new ObjectId();

  const db = createInMemoryDb({
    users: new InMemoryCollection([
      {
        _id: new ObjectId(),
        name: "Platform Admin",
        email: "admin@carwash.com",
        password: adminPassword,
        role: "admin",
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]),
    services: new InMemoryCollection([
      {
        _id: serviceId,
        name: "Premium Car Wash",
        description: "Complete wash + vacuum",
        price: 700,
        duration: 60,
        isActive: true,
      },
    ]),
  });

  const mockStripe = createMockStripe();
  const app = createApp(db, { stripe: mockStripe });

  const adminLogin = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "admin@carwash.com", password: "admin123" },
  });
  const adminToken = adminLogin.data.data.token;

  await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: { name: "Customer One", email: "c1@example.com", password: "password123" },
  });
  const c1Token = (
    await requestJson(app, "/api/v1/users/login", {
      method: "POST",
      body: { email: "c1@example.com", password: "password123" },
    })
  ).data.data.token;

  await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: { name: "Customer Two", email: "c2@example.com", password: "password123" },
  });
  const c2Token = (
    await requestJson(app, "/api/v1/users/login", {
      method: "POST",
      body: { email: "c2@example.com", password: "password123" },
    })
  ).data.data.token;

  const b1User = (
    await requestJson(app, "/api/v1/users/branch", {
      method: "POST",
      token: adminToken,
      body: { name: "B1", email: "b1@carwash.com", password: "branch123" },
    })
  ).data.data.userId;

  const b2User = (
    await requestJson(app, "/api/v1/users/branch", {
      method: "POST",
      token: adminToken,
      body: { name: "B2", email: "b2@carwash.com", password: "branch123" },
    })
  ).data.data.userId;

  const branch1Id = (
    await requestJson(app, "/api/v1/branches", {
      method: "POST",
      token: adminToken,
      body: {
        name: "Branch One",
        phone: "01711111111",
        email: "b1hub@carwash.com",
        address: "Road 1",
        city: "Dhaka",
        area: "Dhanmondi",
        location: { coordinates: [90.37, 23.74] },
        userId: b1User,
      },
    })
  ).data.data._id.toString();

  const branch2Id = (
    await requestJson(app, "/api/v1/branches", {
      method: "POST",
      token: adminToken,
      body: {
        name: "Branch Two",
        phone: "01722222222",
        email: "b2hub@carwash.com",
        address: "Road 2",
        city: "Dhaka",
        area: "Gulshan",
        location: { coordinates: [90.41, 23.79] },
        userId: b2User,
      },
    })
  ).data.data._id.toString();

  const b1Token = (
    await requestJson(app, "/api/v1/users/branch/login", {
      method: "POST",
      body: { email: "b1@carwash.com", password: "branch123" },
    })
  ).data.data.token;

  const b2Token = (
    await requestJson(app, "/api/v1/users/branch/login", {
      method: "POST",
      body: { email: "b2@carwash.com", password: "branch123" },
    })
  ).data.data.token;

  await requestJson(app, `/api/v1/branches/${branch1Id}/services`, {
    method: "POST",
    token: b1Token,
    body: { serviceId: serviceId.toString(), price: 500, isAvailable: true },
  });

  await requestJson(app, `/api/v1/branches/${branch1Id}/availability`, {
    method: "PUT",
    token: b1Token,
    body: {
      weeklySchedule: [
        {
          day: 1,
          isOpen: true,
          openTime: "09:00",
          closeTime: "12:00",
          slotDurationMinutes: 60,
          maxConcurrentBookings: 2,
        },
      ],
    },
  });

  const booking1Id = (
    await requestJson(app, "/api/v1/bookings", {
      method: "POST",
      token: c1Token,
      body: {
        branchId: branch1Id,
        serviceId: serviceId.toString(),
        vehicleInfo: { brand: "Toyota", model: "Axio", registrationNumber: "DH-1111" },
        customerName: "Customer One",
        phone: "01712345678",
        bookingDate: "2026-12-21",
        bookingTime: "09:00",
        address: "Dhaka",
      },
    })
  ).data.data._id.toString();

  const booking2Id = (
    await requestJson(app, "/api/v1/bookings", {
      method: "POST",
      token: c2Token,
      body: {
        branchId: branch1Id,
        serviceId: serviceId.toString(),
        vehicleInfo: { brand: "Honda", model: "Grace", registrationNumber: "DH-2222" },
        customerName: "Customer Two",
        phone: "01812345678",
        bookingDate: "2026-12-21",
        bookingTime: "10:00",
        address: "Dhaka",
      },
    })
  ).data.data._id.toString();

  return {
    app,
    db,
    mockStripe,
    adminToken,
    c1Token,
    c2Token,
    b1Token,
    b2Token,
    branch1Id,
    serviceId: serviceId.toString(),
    booking1Id,
    booking2Id,
  };
};

test("Phase 8 Stripe Checkout, Webhooks, Duplicate Prevention, History, Refunds, and Stats", async () => {
  const {
    app,
    mockStripe,
    adminToken,
    c1Token,
    c2Token,
    b1Token,
    b2Token,
    branch1Id,
    serviceId,
    booking1Id,
    booking2Id,
  } = await setupPaymentTestEnv();

  // 1. Customer cannot create checkout for another customer's booking
  const forbiddenCheckout = await requestJson(
    app,
    "/api/v1/payments/create-checkout",
    {
      method: "POST",
      token: c2Token,
      body: { bookingId: booking1Id },
    },
  );
  assert.equal(forbiddenCheckout.status, 403);

  // 2. Customer 1 creates checkout session; backend ignores tampered amount
  const checkout1 = await requestJson(
    app,
    "/api/v1/payments/create-checkout",
    {
      method: "POST",
      token: c1Token,
      body: { bookingId: booking1Id, amount: 1, currency: "usd" },
    },
  );
  assert.equal(checkout1.status, 201);
  assert.equal(checkout1.data.data.amount, 500);
  const session1Id = checkout1.data.data.checkoutSessionId;
  const payment1Id = checkout1.data.data.paymentId.toString();
  assert.equal(mockStripe.createdSessions[0].params.line_items[0].price_data.unit_amount, 50000);

  // Also create a second pending checkout on booking1 before payment completes (to test duplicate booking payment guard)
  const checkout1Extra = await requestJson(
    app,
    "/api/v1/payments/create-checkout",
    {
      method: "POST",
      token: c1Token,
      body: { bookingId: booking1Id, currency: "usd" },
    },
  );
  assert.equal(checkout1Extra.status, 201);
  const session1ExtraId = checkout1Extra.data.data.checkoutSessionId;

  // 3. Reject invalid Stripe webhook signature
  const invalidWebhook = await requestJson(app, "/api/v1/payments/webhook", {
    method: "POST",
    headers: { "stripe-signature": "t=123,v1=bad_signature" },
    rawBody: JSON.stringify({ id: "evt_bad", type: "checkout.session.completed" }),
  });
  assert.equal(invalidWebhook.status, 400);

  // 4. Successful payment webhook marks payment paid & confirms booking
  const successEvent = {
    id: "evt_success_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: session1Id,
        payment_status: "paid",
        payment_intent: "pi_real_1",
      },
    },
  };
  const signedSuccess = signStripeWebhook(successEvent);
  const webhookOk = await requestJson(app, "/api/v1/payments/webhook", {
    method: "POST",
    headers: { "stripe-signature": signedSuccess.signature },
    rawBody: signedSuccess.payload,
  });
  assert.equal(webhookOk.status, 200);
  assert.equal(webhookOk.data.received, true);

  const paidBooking1 = await requestJson(app, `/api/v1/bookings/${booking1Id}`, {
    token: c1Token,
  });
  assert.equal(paidBooking1.data.data.paymentStatus, "paid");
  assert.equal(paidBooking1.data.data.bookingStatus, "confirmed");

  // 5. Duplicate webhook event is idempotent and does not re-process
  const dupWebhook = await requestJson(app, "/api/v1/payments/webhook", {
    method: "POST",
    headers: { "stripe-signature": signedSuccess.signature },
    rawBody: signedSuccess.payload,
  });
  assert.equal(dupWebhook.status, 200);
  assert.equal(dupWebhook.data.duplicate, true);

  // 6. Cannot create new checkout session for an already-paid booking
  const dupCheckout = await requestJson(
    app,
    "/api/v1/payments/create-checkout",
    {
      method: "POST",
      token: c1Token,
      body: { bookingId: booking1Id },
    },
  );
  assert.equal(dupCheckout.status, 409);

  // Second checkout session webhook for already-paid booking is rejected safely
  const dupBookingEvent = signStripeWebhook({
    id: "evt_dup_booking_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: session1ExtraId,
        payment_status: "paid",
        payment_intent: "pi_real_extra",
      },
    },
  });
  const dupBookingWebhookRes = await requestJson(
    app,
    "/api/v1/payments/webhook",
    {
      method: "POST",
      headers: { "stripe-signature": dupBookingEvent.signature },
      rawBody: dupBookingEvent.payload,
    },
  );
  assert.equal(dupBookingWebhookRes.status, 200);
  assert.equal(dupBookingWebhookRes.data.duplicateBookingPayment, true);

  // 7. Failed payment flow on booking 2
  const checkout2 = await requestJson(
    app,
    "/api/v1/payments/create-checkout",
    {
      method: "POST",
      token: c2Token,
      body: { bookingId: booking2Id },
    },
  );
  const session2Id = checkout2.data.data.checkoutSessionId;
  const payment2Id = checkout2.data.data.paymentId.toString();

  const failedEvent = signStripeWebhook({
    id: "evt_fail_2",
    type: "checkout.session.async_payment_failed",
    data: {
      object: {
        id: session2Id,
      },
    },
  });
  const failWebhookRes = await requestJson(app, "/api/v1/payments/webhook", {
    method: "POST",
    headers: { "stripe-signature": failedEvent.signature },
    rawBody: failedEvent.payload,
  });
  assert.equal(failWebhookRes.status, 200);

  const failedBooking2 = await requestJson(
    app,
    `/api/v1/bookings/${booking2Id}`,
    { token: c2Token },
  );
  assert.equal(failedBooking2.data.data.paymentStatus, "failed");
  assert.equal(failedBooking2.data.data.bookingStatus, "pending_payment");

  // 8. Customer, Branch, and Admin payment history & isolation
  const c1History = await requestJson(app, "/api/v1/payments/my", {
    token: c1Token,
  });
  assert.equal(c1History.status, 200);
  assert.equal(c1History.data.totalPayments, 2);

  const b1History = await requestJson(app, "/api/v1/payments/branch", {
    token: b1Token,
  });
  assert.equal(b1History.status, 200);
  assert.equal(b1History.data.totalPayments, 3);

  const b2History = await requestJson(app, "/api/v1/payments/branch", {
    token: b2Token,
  });
  assert.equal(b2History.status, 200);
  assert.equal(b2History.data.totalPayments, 0);

  const adminAllPayments = await requestJson(
    app,
    "/api/v1/payments?status=paid",
    { token: adminToken },
  );
  assert.equal(adminAllPayments.status, 200);
  assert.equal(adminAllPayments.data.totalPayments, 1);

  // 9. Payment statistics before refund
  const statsBeforeRefund = await requestJson(app, "/api/v1/payments/stats", {
    token: b1Token,
  });
  assert.equal(statsBeforeRefund.status, 200);
  assert.equal(statsBeforeRefund.data.data.paidPayments, 1);
  assert.equal(statsBeforeRefund.data.data.failedPayments, 2);
  assert.equal(statsBeforeRefund.data.data.totalVerifiedRevenue, 500);

  // 10. Refunds: admin-only, cannot refund failed payment, refunds paid payment & updates booking
  const custRefundAttempt = await requestJson(
    app,
    `/api/v1/payments/${payment1Id}/refund`,
    { method: "POST", token: c1Token, body: { reason: "Want refund" } },
  );
  assert.equal(custRefundAttempt.status, 403);

  const failedRefundAttempt = await requestJson(
    app,
    `/api/v1/payments/${payment2Id}/refund`,
    { method: "POST", token: adminToken, body: { reason: "Invalid" } },
  );
  assert.equal(failedRefundAttempt.status, 400);

  const refundOk = await requestJson(
    app,
    `/api/v1/payments/${payment1Id}/refund`,
    {
      method: "POST",
      token: adminToken,
      body: { reason: "Customer requested cancellation" },
    },
  );
  assert.equal(refundOk.status, 200);
  assert.equal(refundOk.data.data.status, "refunded");
  assert.equal(refundOk.data.data.refundAmount, 500);

  const refundedBooking1 = await requestJson(
    app,
    `/api/v1/bookings/${booking1Id}`,
    { token: adminToken },
  );
  assert.equal(refundedBooking1.data.data.paymentStatus, "refunded");
  assert.equal(refundedBooking1.data.data.bookingStatus, "cancelled");

  const doubleRefund = await requestJson(
    app,
    `/api/v1/payments/${payment1Id}/refund`,
    { method: "POST", token: adminToken, body: {} },
  );
  assert.equal(doubleRefund.status, 400);

  const statsAfterRefund = await requestJson(app, "/api/v1/payments/stats", {
    token: adminToken,
  });
  assert.equal(statsAfterRefund.data.data.refundedPayments, 1);
  assert.equal(statsAfterRefund.data.data.totalRefundedAmount, 500);
  assert.equal(statsAfterRefund.data.data.totalVerifiedRevenue, 0);

  // 11. verify-session updates payment status without needing webhook forwarding
  const booking3Id = (
    await requestJson(app, "/api/v1/bookings", {
      method: "POST",
      token: c1Token,
      body: {
        branchId: branch1Id,
        serviceId,
        vehicleInfo: { brand: "Nissan", model: "Sunny", registrationNumber: "DH-3333" },
        customerName: "Customer One",
        phone: "01712345678",
        bookingDate: "2026-12-21",
        bookingTime: "11:00",
        address: "Dhaka",
      },
    })
  ).data.data._id.toString();

  const checkout3 = await requestJson(
    app,
    "/api/v1/payments/create-checkout",
    {
      method: "POST",
      token: c1Token,
      body: { bookingId: booking3Id },
    },
  );
  const session3Id = checkout3.data.data.checkoutSessionId;
  const payment3Id = checkout3.data.data.paymentId.toString();

  // Simulate Stripe Checkout completing on Stripe's side
  mockStripe.sessionStates.get(session3Id).payment_status = "paid";
  mockStripe.sessionStates.get(session3Id).status = "complete";

  // Customer 2 cannot verify Customer 1's session
  const c2VerifyAttempt = await requestJson(
    app,
    "/api/v1/payments/verify-session",
    {
      method: "POST",
      token: c2Token,
      body: { sessionId: session3Id },
    },
  );
  assert.equal(c2VerifyAttempt.status, 403);

  const verifyOk = await requestJson(app, "/api/v1/payments/verify-session", {
    method: "POST",
    token: c1Token,
    body: { sessionId: session3Id },
  });
  assert.equal(verifyOk.status, 200);
  assert.equal(verifyOk.data.data.payment.status, "paid");
  assert.equal(verifyOk.data.data.booking.paymentStatus, "paid");
  assert.equal(verifyOk.data.data.booking.bookingStatus, "confirmed");

  // 12. Admin manual payment status update & Branch booking payment-status update
  const custManualAttempt = await requestJson(
    app,
    `/api/v1/payments/${payment3Id}/status`,
    {
      method: "PATCH",
      token: c1Token,
      body: { status: "pending" },
    },
  );
  assert.equal(custManualAttempt.status, 403);

  const adminManualStatus = await requestJson(
    app,
    `/api/v1/payments/${payment3Id}/status`,
    {
      method: "PATCH",
      token: adminToken,
      body: { status: "pending", note: "Reset for verification" },
    },
  );
  assert.equal(adminManualStatus.status, 200);
  assert.equal(adminManualStatus.data.data.payment.status, "pending");
  assert.equal(adminManualStatus.data.data.booking.paymentStatus, "pending");

  // Branch owner marks booking3 as paid directly (e.g. cash/manual confirmation)
  const b2PaymentStatusAttempt = await requestJson(
    app,
    `/api/v1/bookings/${booking3Id}/payment-status`,
    {
      method: "PATCH",
      token: b2Token,
      body: { paymentStatus: "paid" },
    },
  );
  assert.equal(b2PaymentStatusAttempt.status, 404);

  const b1MarkPaid = await requestJson(
    app,
    `/api/v1/bookings/${booking3Id}/payment-status`,
    {
      method: "PATCH",
      token: b1Token,
      body: { paymentStatus: "paid", note: "Paid at branch counter" },
    },
  );
  assert.equal(b1MarkPaid.status, 200);
  assert.equal(b1MarkPaid.data.data.paymentStatus, "paid");

  // 13. Branch can also update paymentStatus via PATCH /bookings/:id/status or PATCH /bookings/:id
  const branchResetPayment = await requestJson(
    app,
    `/api/v1/bookings/${booking3Id}/status`,
    {
      method: "PATCH",
      token: b1Token,
      body: { paymentStatus: "pending" },
    },
  );
  assert.equal(branchResetPayment.status, 200);
  assert.equal(branchResetPayment.data.data.paymentStatus, "pending");

  const branchPatchPayment = await requestJson(
    app,
    `/api/v1/bookings/${booking3Id}`,
    {
      method: "PATCH",
      token: b1Token,
      body: { paymentStatus: "paid" },
    },
  );
  assert.equal(branchPatchPayment.status, 200);
  assert.equal(branchPatchPayment.data.data.paymentStatus, "paid");

  // 14. Auto-reconciliation syncs pending Stripe Checkout sessions when listing bookings/payments
  const ckAuto = await requestJson(app, "/api/v1/payments/create-checkout", {
    method: "POST",
    token: c2Token,
    body: { bookingId: booking2Id },
  });
  const autoSessionId = ckAuto.data.data.checkoutSessionId;
  mockStripe.sessionStates.get(autoSessionId).payment_status = "paid";
  mockStripe.sessionStates.get(autoSessionId).status = "complete";

  // Simply fetching customer's bookings automatically reconciles Stripe Checkout status
  const autoSyncedBooking = await requestJson(
    app,
    `/api/v1/bookings/${booking2Id}`,
    { token: c2Token },
  );
  assert.equal(autoSyncedBooking.status, 200);
  assert.equal(autoSyncedBooking.data.data.paymentStatus, "paid");
  assert.equal(autoSyncedBooking.data.data.bookingStatus, "confirmed");
});

test("Manual and backfilled payment records omit absent Checkout session IDs", async () => {
  const { app, db, b1Token, booking1Id, branch1Id } =
    await setupPaymentTestEnv();

  const manualPaid = await requestJson(
    app,
    `/api/v1/bookings/${booking1Id}/payment-status`,
    {
      method: "PATCH",
      token: b1Token,
      body: { paymentStatus: "paid", note: "Paid at branch" },
    },
  );
  assert.equal(manualPaid.status, 200);
  const manualPayment = await db
    .collection("payments")
    .findOne({ bookingId: booking1Id });
  assert.equal(manualPayment.status, "paid");
  assert.equal(
    Object.prototype.hasOwnProperty.call(manualPayment, "checkoutSessionId"),
    false,
  );

  const legacyPaidId = new ObjectId();
  await db.collection("booking").insertOne({
    _id: legacyPaidId,
    userId: new ObjectId().toString(),
    branchId: branch1Id,
    price: 250,
    paymentStatus: "paid",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const branchPayments = await requestJson(
    app,
    "/api/v1/payments/branch",
    { token: b1Token },
  );
  assert.equal(branchPayments.status, 200);
  const backfilledPayment = await db
    .collection("payments")
    .findOne({ bookingId: legacyPaidId.toString() });
  assert.equal(
    Object.prototype.hasOwnProperty.call(backfilledPayment, "checkoutSessionId"),
    false,
  );
});

test("Backfill legacy paid bookings and track manual refund/failed booking updates", async () => {
  const { app, db, adminToken, b1Token, branch1Id, serviceId } =
    await setupPaymentTestEnv();

  const legacyPaidId = new ObjectId();
  const legacyRefundTargetId = new ObjectId();
  const now = new Date();

  // Simulate existing bookings in DB with no matching payments collection records
  await db.collection("booking").insertOne({
    _id: legacyPaidId,
    userId: new ObjectId().toString(),
    branchId: branch1Id,
    branchName: "Branch One",
    serviceId,
    serviceName: "Premium Car Wash",
    price: 750,
    customerName: "Legacy Paid Customer",
    bookingDate: "2026-12-20",
    bookingTime: "09:00",
    bookingStatus: "completed",
    status: "completed",
    paymentStatus: "paid",
    createdAt: now,
    updatedAt: now,
  });

  await db.collection("booking").insertOne({
    _id: legacyRefundTargetId,
    userId: new ObjectId().toString(),
    branchId: branch1Id,
    branchName: "Branch One",
    serviceId,
    serviceName: "Premium Car Wash",
    price: 300,
    customerName: "Manual Refund Customer",
    bookingDate: "2026-12-20",
    bookingTime: "10:00",
    bookingStatus: "confirmed",
    status: "confirmed",
    paymentStatus: "pending",
    createdAt: now,
    updatedAt: now,
  });

  // 1. Branch payment stats & list automatically backfill legacy paid and pending bookings
  const branchStats = await requestJson(app, "/api/v1/payments/stats", {
    token: b1Token,
  });
  assert.equal(branchStats.status, 200);
  assert.equal(branchStats.data.data.paidPayments, 1);
  assert.equal(branchStats.data.data.pendingPayments, 1);
  assert.equal(branchStats.data.data.totalPayments, 2);
  assert.equal(branchStats.data.data.totalVerifiedRevenue, 750);

  const branchList = await requestJson(app, "/api/v1/payments/branch", {
    token: b1Token,
  });
  assert.equal(branchList.status, 200);
  assert.equal(branchList.data.data.length, 2);
  assert.ok(
    branchList.data.data.some((p) => p.bookingId === legacyPaidId.toString()),
  );

  // 2. Manual refund without prior Stripe payment creates a refunded payment record
  const manualRefund = await requestJson(
    app,
    `/api/v1/bookings/${legacyRefundTargetId.toString()}/payment-status`,
    {
      method: "PATCH",
      token: adminToken,
      body: { paymentStatus: "refunded", note: "Cash refund at desk" },
    },
  );
  assert.equal(manualRefund.status, 200);
  assert.equal(manualRefund.data.data.paymentStatus, "refunded");

  const statsAfterManualRefund = await requestJson(
    app,
    "/api/v1/payments/stats",
    { token: adminToken },
  );
  assert.equal(statsAfterManualRefund.data.data.paidPayments, 1);
  assert.equal(statsAfterManualRefund.data.data.refundedPayments, 1);
  assert.equal(statsAfterManualRefund.data.data.totalPayments, 2);
  assert.equal(statsAfterManualRefund.data.data.totalRefundedAmount, 300);
});

test("Concurrent verify-session and pending sync never downgrade paid payment to failed", async () => {
  const { app, db, mockStripe, adminToken, c1Token, booking1Id } =
    await setupPaymentTestEnv();

  const checkout = await requestJson(app, "/api/v1/payments/create-checkout", {
    method: "POST",
    token: c1Token,
    body: { bookingId: booking1Id },
  });
  assert.equal(checkout.status, 201);
  const { checkoutSessionId: sessionId, paymentId } = checkout.data.data;

  const session = mockStripe.sessionStates.get(sessionId);
  session.payment_status = "paid";
  session.status = "complete";

  // Simulate GET /payments (syncPendingStripePayments) reading the pending record
  // first and waiting on Stripe while POST /verify-session marks it paid.
  let retrieveCall = 0;
  const origRetrieve = mockStripe.checkout.sessions.retrieve.bind(
    mockStripe.checkout.sessions,
  );
  mockStripe.checkout.sessions.retrieve = async (id) => {
    retrieveCall += 1;
    if (retrieveCall === 1) {
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    return origRetrieve(id);
  };

  const syncReq = requestJson(app, "/api/v1/payments", { token: adminToken });
  await new Promise((resolve) => setTimeout(resolve, 10));
  const verifyReq = requestJson(app, "/api/v1/payments/verify-session", {
    method: "POST",
    token: c1Token,
    body: { sessionId },
  });

  const [syncRes, verifyRes] = await Promise.all([syncReq, verifyReq]);
  assert.equal(syncRes.status, 200);
  assert.equal(verifyRes.status, 200);

  const paymentDoc = await db
    .collection("payments")
    .findOne({ _id: new ObjectId(paymentId) });
  assert.equal(paymentDoc.status, "paid");
  assert.equal(paymentDoc.failureReason, undefined);

  const statsRes = await requestJson(app, "/api/v1/payments/stats", {
    token: adminToken,
  });
  assert.equal(statsRes.status, 200);
  assert.equal(statsRes.data.data.paidPayments, 1);
  assert.equal(statsRes.data.data.failedPayments, 0);
  assert.equal(statsRes.data.data.totalVerifiedRevenue, 500);
});

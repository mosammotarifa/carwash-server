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
  let counter = 0;
  return {
    checkout: {
      sessions: {
        async create() {
          counter += 1;
          return {
            id: `cs_rem_${counter}`,
            url: `https://checkout.stripe.com/pay/cs_rem_${counter}`,
            payment_intent: `pi_rem_${counter}`,
          };
        },
      },
    },
    webhooks: {
      constructEvent(payload, sig, secret) {
        return stripeHelper.webhooks.constructEvent(payload, sig, secret);
      },
    },
  };
};

const signEvent = (eventObj) => {
  const payload = JSON.stringify(eventObj);
  const signature = stripeHelper.webhooks.generateTestHeaderString({
    payload,
    secret: process.env.STRIPE_WEBHOOK_SECRET,
  });
  return { payload, signature };
};

test("Phases 3, 9, 10, 11 & 404 Handler: Services, Reviews, Dashboards, and Notifications", async () => {
  const adminPassword = await bcrypt.hash("admin123", 10);
  const sentEmails = [];
  const mockMailer = {
    async sendMail(mail) {
      sentEmails.push(mail);
    },
  };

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
  });

  const app = createApp(db, {
    stripe: createMockStripe(),
    mailer: mockMailer,
  });

  // 0. 404 not-found middleware returns JSON 404
  const notFoundRes = await requestJson(app, "/api/v1/nonexistent-endpoint");
  assert.equal(notFoundRes.status, 404);
  assert.equal(notFoundRes.data.success, false);

  const adminToken = (
    await requestJson(app, "/api/v1/users/login", {
      method: "POST",
      body: { email: "admin@carwash.com", password: "admin123" },
    })
  ).data.data.token;

  // Setup customers and branch account first so branch creates its own services
  await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: { name: "Jane Doe", email: "jane@example.com", password: "password123" },
  });
  const custToken = (
    await requestJson(app, "/api/v1/users/login", {
      method: "POST",
      body: { email: "jane@example.com", password: "password123" },
    })
  ).data.data.token;

  await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: { name: "Other User", email: "other@example.com", password: "password123" },
  });
  const otherToken = (
    await requestJson(app, "/api/v1/users/login", {
      method: "POST",
      body: { email: "other@example.com", password: "password123" },
    })
  ).data.data.token;

  const branchUserId = (
    await requestJson(app, "/api/v1/users/branch", {
      method: "POST",
      token: adminToken,
      body: { name: "Branch Admin", email: "b@carwash.com", password: "branch123" },
    })
  ).data.data.userId;

  const branchId = (
    await requestJson(app, "/api/v1/branches", {
      method: "POST",
      token: adminToken,
      body: {
        name: "Banani Studio",
        phone: "01711111111",
        email: "banani@carwash.com",
        address: "Road 11",
        city: "Dhaka",
        area: "Banani",
        location: { coordinates: [90.404, 23.793] },
        userId: branchUserId,
      },
    })
  ).data.data._id.toString();

  const branchToken = (
    await requestJson(app, "/api/v1/users/branch/login", {
      method: "POST",
      body: { email: "b@carwash.com", password: "branch123" },
    })
  ).data.data.token;

  // 1. Phase 3: Only branch role can create services (admin & customer get 403)
  const adminCreateSvcDenied = await requestJson(app, "/api/v1/services", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Admin Attempt",
      description: "Should fail",
      price: 500,
    },
  });
  assert.equal(adminCreateSvcDenied.status, 403);

  const custCreateSvcDenied = await requestJson(app, "/api/v1/services", {
    method: "POST",
    token: custToken,
    body: {
      name: "Customer Attempt",
      description: "Should fail",
      price: 500,
    },
  });
  assert.equal(custCreateSvcDenied.status, 403);

  const svc1Res = await requestJson(app, "/api/v1/services", {
    method: "POST",
    token: branchToken,
    body: {
      name: "Ceramic Coating",
      description: "Long-lasting exterior protection",
      price: 2200,
      duration: 120,
      category: "Detailing",
      image: "/services/ceramic.jpg",
      isActive: true,
    },
  });
  assert.equal(svc1Res.status, 201);
  assert.equal(svc1Res.data.data.category, "Detailing");
  assert.equal(svc1Res.data.data.duration, 120);
  const serviceId = svc1Res.data.data._id.toString();

  const svc2Res = await requestJson(app, "/api/v1/services", {
    method: "POST",
    token: branchToken,
    body: {
      name: "Old Seasonal Wash",
      description: "Seasonal offer",
      price: 400,
      duration: 30,
      category: "Seasonal",
      image: "/services/old.jpg",
      isActive: false,
    },
  });
  assert.equal(svc2Res.status, 201);
  const inactiveServiceId = svc2Res.data.data._id.toString();

  const publicServices = await requestJson(
    app,
    "/api/v1/services?category=detailing",
  );
  assert.equal(publicServices.status, 200);
  assert.equal(publicServices.data.totalServices, 1);

  const adminAllServices = await requestJson(
    app,
    "/api/v1/services?includeInactive=true&sort=price_desc",
    { token: adminToken },
  );
  assert.equal(adminAllServices.data.totalServices, 2);
  assert.equal(adminAllServices.data.data[0].name, "Ceramic Coating");
  assert.equal(adminAllServices.data.data[1].name, "Old Seasonal Wash");

  const sortedAsc = await requestJson(
    app,
    "/api/v1/services?includeInactive=true&sortBy=price&sort=asc",
    { token: adminToken },
  );
  assert.equal(sortedAsc.data.data[0].name, "Old Seasonal Wash");

  const activateSvc2 = await requestJson(
    app,
    `/api/v1/services/${inactiveServiceId}/status`,
    {
      method: "PATCH",
      token: branchToken,
      body: { isActive: true },
    },
  );
  assert.equal(activateSvc2.status, 200);
  assert.equal(activateSvc2.data.data.isActive, true);

  await requestJson(app, `/api/v1/branches/${branchId}/availability`, {
    method: "PUT",
    token: branchToken,
    body: {
      weeklySchedule: [
        {
          day: 1,
          isOpen: true,
          openTime: "09:00",
          closeTime: "13:00",
          slotDurationMinutes: 60,
          maxConcurrentBookings: 2,
        },
      ],
    },
  });

  // Create two bookings: booking1 (paid & completed) and booking2 (cancelled)
  const b1Id = (
    await requestJson(app, "/api/v1/bookings", {
      method: "POST",
      token: custToken,
      body: {
        branchId,
        serviceId,
        vehicleInfo: { brand: "BMW", model: "X5", registrationNumber: "DH-9999" },
        customerName: "Jane Doe",
        phone: "01712345678",
        bookingDate: "2026-12-21",
        bookingTime: "09:00",
        address: "Banani",
      },
    })
  ).data.data._id.toString();

  const b2Id = (
    await requestJson(app, "/api/v1/bookings", {
      method: "POST",
      token: custToken,
      body: {
        branchId,
        serviceId,
        vehicleInfo: { brand: "BMW", model: "X5", registrationNumber: "DH-9999" },
        customerName: "Jane Doe",
        phone: "01712345678",
        bookingDate: "2026-12-21",
        bookingTime: "10:00",
        address: "Banani",
      },
    })
  ).data.data._id.toString();

  // Booking3 for failed payment test
  const b3Id = (
    await requestJson(app, "/api/v1/bookings", {
      method: "POST",
      token: otherToken,
      body: {
        branchId,
        serviceId,
        vehicleInfo: { brand: "Audi", model: "A4", registrationNumber: "DH-7777" },
        customerName: "Other User",
        phone: "01812345678",
        bookingDate: "2026-12-21",
        bookingTime: "11:00",
        address: "Banani",
      },
    })
  ).data.data._id.toString();

  // Pay booking1 via checkout + webhook
  const ck1 = await requestJson(app, "/api/v1/payments/create-checkout", {
    method: "POST",
    token: custToken,
    body: { bookingId: b1Id },
  });
  const okWebhook = signEvent({
    id: "evt_rem_ok_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: ck1.data.data.checkoutSessionId,
        payment_status: "paid",
        payment_intent: "pi_rem_real_1",
      },
    },
  });
  await requestJson(app, "/api/v1/payments/webhook", {
    method: "POST",
    headers: { "stripe-signature": okWebhook.signature },
    rawBody: okWebhook.payload,
  });

  // Fail payment on booking3
  const ck3 = await requestJson(app, "/api/v1/payments/create-checkout", {
    method: "POST",
    token: otherToken,
    body: { bookingId: b3Id },
  });
  const failWebhook = signEvent({
    id: "evt_rem_fail_3",
    type: "checkout.session.expired",
    data: { object: { id: ck3.data.data.checkoutSessionId } },
  });
  await requestJson(app, "/api/v1/payments/webhook", {
    method: "POST",
    headers: { "stripe-signature": failWebhook.signature },
    rawBody: failWebhook.payload,
  });

  // 2. Phase 9: Cannot review uncompleted booking
  const uncompletedReview = await requestJson(app, "/api/v1/reviews", {
    method: "POST",
    token: custToken,
    body: { bookingId: b1Id, rating: 5, comment: "Too early" },
  });
  assert.equal(uncompletedReview.status, 400);

  // Complete booking1 & cancel booking2
  await requestJson(app, `/api/v1/bookings/${b1Id}/status`, {
    method: "PATCH",
    token: branchToken,
    body: { bookingStatus: "in_progress" },
  });
  await requestJson(app, `/api/v1/bookings/${b1Id}/status`, {
    method: "PATCH",
    token: branchToken,
    body: { bookingStatus: "completed" },
  });
  await requestJson(app, `/api/v1/bookings/${b2Id}/cancel`, {
    method: "PATCH",
    token: custToken,
    body: { reason: "Plans changed" },
  });

  // Submit valid review on completed booking1
  const reviewRes = await requestJson(app, "/api/v1/reviews", {
    method: "POST",
    token: custToken,
    body: { bookingId: b1Id, rating: 5, comment: "Spotless finish!" },
  });
  assert.equal(reviewRes.status, 201);
  assert.equal(reviewRes.data.data.branchRating.averageRating, 5);
  const reviewId = reviewRes.data.data._id.toString();

  // Prevent duplicate review
  const dupReview = await requestJson(app, "/api/v1/reviews", {
    method: "POST",
    token: custToken,
    body: { bookingId: b1Id, rating: 4, comment: "Again" },
  });
  assert.equal(dupReview.status, 409);

  // Public branch & service reviews
  const branchReviews = await requestJson(
    app,
    `/api/v1/reviews/branch/${branchId}`,
  );
  assert.equal(branchReviews.status, 200);
  assert.equal(branchReviews.data.totalReviews, 1);
  assert.equal(branchReviews.data.averageRating, 5);

  const serviceReviews = await requestJson(
    app,
    `/api/v1/reviews/service/${serviceId}`,
  );
  assert.equal(serviceReviews.status, 200);
  assert.equal(serviceReviews.data.totalReviews, 1);

  // Admin review moderation recalculates branch rating
  const hideReview = await requestJson(
    app,
    `/api/v1/reviews/${reviewId}/visibility`,
    {
      method: "PATCH",
      token: adminToken,
      body: { isVisible: false, moderationNote: "Hidden for test" },
    },
  );
  assert.equal(hideReview.status, 200);
  assert.equal(hideReview.data.branchRating.averageRating, 0);

  const branchAfterMod = await requestJson(
    app,
    `/api/v1/branches/${branchId}`,
  );
  assert.equal(branchAfterMod.data.data.averageRating, 0);
  assert.equal(branchAfterMod.data.data.totalReviews, 0);

  // Re-show review
  await requestJson(app, `/api/v1/reviews/${reviewId}/visibility`, {
    method: "PATCH",
    token: adminToken,
    body: { isVisible: true },
  });

  // 3. Phase 10: Dashboards (Admin, Branch, Customer)
  const adminDash = await requestJson(app, "/api/v1/dashboard/admin", {
    token: adminToken,
  });
  assert.equal(adminDash.status, 200);
  assert.equal(adminDash.data.data.totalCustomers, 2);
  assert.equal(adminDash.data.data.totalBranches, 1);
  assert.equal(adminDash.data.data.activeBranches, 1);
  assert.equal(adminDash.data.data.totalBookings, 3);
  assert.equal(adminDash.data.data.completedBookings, 1);
  assert.equal(adminDash.data.data.cancelledBookings, 1);
  assert.equal(adminDash.data.data.totalVerifiedRevenue, 2200);
  assert.equal(adminDash.data.data.monthlyRevenue.length, 1);
  assert.equal(adminDash.data.data.branchWiseRevenue[0].revenue, 2200);
  assert.equal(adminDash.data.data.popularServices[0].serviceName, "Ceramic Coating");

  const branchDash = await requestJson(app, "/api/v1/dashboard/branch", {
    token: branchToken,
  });
  assert.equal(branchDash.status, 200);
  assert.equal(branchDash.data.data.totalBranchBookings, 3);
  assert.equal(branchDash.data.data.completedBookings, 1);
  assert.equal(branchDash.data.data.branchRevenue, 2200);

  const custDash = await requestJson(app, "/api/v1/dashboard/customer", {
    token: custToken,
  });
  assert.equal(custDash.status, 200);
  assert.equal(custDash.data.data.totalBookings, 2);
  assert.equal(custDash.data.data.completedBookings, 1);
  assert.equal(custDash.data.data.cancelledBookings, 1);
  assert.equal(custDash.data.data.totalVerifiedSpent, 2200);
  assert.equal(custDash.data.data.paymentHistory.length, 1);

  // 4. Phase 11: Notifications & email dispatch
  // Customer 1 should have: payment_success, booking_confirmation, booking_completion, booking_cancellation
  const custNotifs = await requestJson(app, "/api/v1/notifications/my", {
    token: custToken,
  });
  assert.equal(custNotifs.status, 200);
  assert.equal(custNotifs.data.totalNotifications, 4);
  assert.equal(custNotifs.data.unreadCount, 4);

  const types = custNotifs.data.data.map((n) => n.type);
  assert.ok(types.includes("payment_success"));
  assert.ok(types.includes("booking_confirmation"));
  assert.ok(types.includes("booking_completion"));
  assert.ok(types.includes("booking_cancellation"));

  const firstNotifId = custNotifs.data.data[0]._id.toString();
  const markOne = await requestJson(
    app,
    `/api/v1/notifications/${firstNotifId}/read`,
    { method: "PATCH", token: custToken },
  );
  assert.equal(markOne.status, 200);
  assert.equal(markOne.data.data.isRead, true);

  const markAll = await requestJson(app, "/api/v1/notifications/read-all", {
    method: "PATCH",
    token: custToken,
  });
  assert.equal(markAll.status, 200);
  assert.equal(markAll.data.data.modifiedCount, 3);

  // Other customer received payment_failure email + notification
  const otherNotifs = await requestJson(app, "/api/v1/notifications/my", {
    token: otherToken,
  });
  assert.equal(otherNotifs.data.totalNotifications, 1);
  assert.equal(otherNotifs.data.data[0].type, "payment_failure");

  // 5 emails dispatched total (4 to Jane, 1 to Other)
  assert.equal(sentEmails.length, 5);
});

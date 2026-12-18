const test = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-key";

const { createApp } = require("../index");
const { InMemoryCollection, createInMemoryDb, requestJson } = require("./helpers");

const setupBookingTestEnv = async () => {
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
        description: "Exterior wash + interior vacuum",
        price: 700,
        duration: 60,
        category: "Premium",
        isActive: true,
      },
    ]),
  });

  const app = createApp(db);

  const adminLogin = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "admin@carwash.com", password: "admin123" },
  });
  const adminToken = adminLogin.data.data.token;

  // Create two customers
  await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: { name: "Customer One", email: "c1@example.com", password: "password123" },
  });
  const c1Login = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "c1@example.com", password: "password123" },
  });
  const c1Token = c1Login.data.data.token;

  await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: { name: "Customer Two", email: "c2@example.com", password: "password123" },
  });
  const c2Login = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "c2@example.com", password: "password123" },
  });
  const c2Token = c2Login.data.data.token;

  // Create two branch accounts & branches
  const b1Acc = await requestJson(app, "/api/v1/users/branch", {
    method: "POST",
    token: adminToken,
    body: { name: "Branch1 User", email: "b1@carwash.com", password: "branch123" },
  });
  const b2Acc = await requestJson(app, "/api/v1/users/branch", {
    method: "POST",
    token: adminToken,
    body: { name: "Branch2 User", email: "b2@carwash.com", password: "branch123" },
  });

  const branch1Res = await requestJson(app, "/api/v1/branches", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Dhanmondi Branch",
      phone: "01711111111",
      email: "dhanmondi@carwash.com",
      address: "Road 5",
      city: "Dhaka",
      area: "Dhanmondi",
      location: { coordinates: [90.3742, 23.7461] },
      userId: b1Acc.data.data.userId,
    },
  });
  const branch1Id = branch1Res.data.data._id.toString();

  const branch2Res = await requestJson(app, "/api/v1/branches", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Gulshan Branch",
      phone: "01722222222",
      email: "gulshan@carwash.com",
      address: "Avenue 1",
      city: "Dhaka",
      area: "Gulshan",
      location: { coordinates: [90.4125, 23.7925] },
      userId: b2Acc.data.data.userId,
    },
  });
  const branch2Id = branch2Res.data.data._id.toString();

  const b1Login = await requestJson(app, "/api/v1/users/branch/login", {
    method: "POST",
    body: { email: "b1@carwash.com", password: "branch123" },
  });
  const b1Token = b1Login.data.data.token;

  const b2Login = await requestJson(app, "/api/v1/users/branch/login", {
    method: "POST",
    body: { email: "b2@carwash.com", password: "branch123" },
  });
  const b2Token = b2Login.data.data.token;

  // Enable service on branch1 with custom price 850 (base is 700)
  await requestJson(app, `/api/v1/branches/${branch1Id}/services`, {
    method: "POST",
    token: b1Token,
    body: { serviceId: serviceId.toString(), price: 850, isAvailable: true },
  });

  // Configure branch1 availability: Mondays (day 1) open 09:00-11:00, 60m slots, 1 bay
  // 2026-12-21 is Monday, 2026-12-25 is holiday, 2026-12-20 is Sunday (closed)
  await requestJson(app, `/api/v1/branches/${branch1Id}/availability`, {
    method: "PUT",
    token: b1Token,
    body: {
      weeklySchedule: [
        { day: 0, isOpen: false },
        {
          day: 1,
          isOpen: true,
          openTime: "09:00",
          closeTime: "11:00",
          slotDurationMinutes: 60,
          maxConcurrentBookings: 1,
        },
      ],
      holidays: ["2026-12-25"],
    },
  });

  return {
    app,
    adminToken,
    c1Token,
    c2Token,
    b1Token,
    b2Token,
    branch1Id,
    branch2Id,
    serviceId: serviceId.toString(),
  };
};

test("Phase 5 & 6 Vehicles, Slot Validation, Double-Booking Prevention, Status, Cancellation, and Stats", async () => {
  const {
    app,
    adminToken,
    c1Token,
    c2Token,
    b1Token,
    b2Token,
    branch1Id,
    branch2Id,
    serviceId,
  } = await setupBookingTestEnv();

  // 1. Vehicle CRUD & ownership isolation
  const v1Res = await requestJson(app, "/api/v1/vehicles", {
    method: "POST",
    token: c1Token,
    body: {
      vehicleName: "Family Sedan",
      brand: "Toyota",
      model: "Corolla",
      year: 2022,
      color: "White",
      registrationNumber: "dhaka-ga-1234",
    },
  });
  assert.equal(v1Res.status, 201);
  assert.equal(v1Res.data.data.registrationNumber, "DHAKA-GA-1234");
  const vehicle1Id = v1Res.data.data._id.toString();

  const c2ReadV1 = await requestJson(app, `/api/v1/vehicles/${vehicle1Id}`, {
    token: c2Token,
  });
  assert.equal(c2ReadV1.status, 404);

  const v1Update = await requestJson(app, `/api/v1/vehicles/${vehicle1Id}`, {
    method: "PATCH",
    token: c1Token,
    body: { color: "Silver" },
  });
  assert.equal(v1Update.status, 200);
  assert.equal(v1Update.data.data.color, "Silver");

  // 2. Available booking dates endpoint
  const availDates = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/available-dates?startDate=2026-12-20&days=7`,
  );
  assert.equal(availDates.status, 200);
  assert.equal(availDates.data.data.length, 1);
  assert.equal(availDates.data.data[0].date, "2026-12-21");
  assert.equal(availDates.data.data[0].availableSlotsCount, 2);

  // 3. Reject booking for service not enabled on branch2
  const disabledBranchSvc = await requestJson(app, "/api/v1/bookings", {
    method: "POST",
    token: c1Token,
    body: {
      branchId: branch2Id,
      serviceId,
      vehicleId: vehicle1Id,
      customerName: "Customer One",
      phone: "01712345678",
      bookingDate: "2026-12-21",
      bookingTime: "09:00",
      address: "Dhaka",
    },
  });
  assert.equal(disabledBranchSvc.status, 400);

  // 4. Reject booking on closed day, holiday, and invalid slot time
  const closedDay = await requestJson(app, "/api/v1/bookings", {
    method: "POST",
    token: c1Token,
    body: {
      branchId: branch1Id,
      serviceId,
      vehicleId: vehicle1Id,
      customerName: "Customer One",
      phone: "01712345678",
      bookingDate: "2026-12-20",
      bookingTime: "09:00",
      address: "Dhaka",
    },
  });
  assert.equal(closedDay.status, 400);

  const holidayDay = await requestJson(app, "/api/v1/bookings", {
    method: "POST",
    token: c1Token,
    body: {
      branchId: branch1Id,
      serviceId,
      vehicleId: vehicle1Id,
      customerName: "Customer One",
      phone: "01712345678",
      bookingDate: "2026-12-25",
      bookingTime: "09:00",
      address: "Dhaka",
    },
  });
  assert.equal(holidayDay.status, 400);

  const invalidSlotTime = await requestJson(app, "/api/v1/bookings", {
    method: "POST",
    token: c1Token,
    body: {
      branchId: branch1Id,
      serviceId,
      vehicleId: vehicle1Id,
      customerName: "Customer One",
      phone: "01712345678",
      bookingDate: "2026-12-21",
      bookingTime: "15:00",
      address: "Dhaka",
    },
  });
  assert.equal(invalidSlotTime.status, 400);

  // 5. Reject booking using another customer's vehicle
  const stolenVehicle = await requestJson(app, "/api/v1/bookings", {
    method: "POST",
    token: c2Token,
    body: {
      branchId: branch1Id,
      serviceId,
      vehicleId: vehicle1Id,
      customerName: "Customer Two",
      phone: "01812345678",
      bookingDate: "2026-12-21",
      bookingTime: "09:00",
      address: "Dhaka",
    },
  });
  assert.equal(stolenVehicle.status, 403);

  // 6. Successful booking calculates price server-side (ignores tampered price) & snapshots vehicleInfo
  const createRes = await requestJson(app, "/api/v1/bookings", {
    method: "POST",
    token: c1Token,
    body: {
      branchId: branch1Id,
      serviceId,
      vehicleId: vehicle1Id,
      customerName: "Customer One",
      phone: "01712345678",
      bookingDate: "2026-12-21",
      bookingTime: "09:00",
      address: "House 10, Road 5",
      price: 1, // tampered client price must be ignored
    },
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.data.data.price, 850);
  assert.equal(createRes.data.data.serviceName, "Premium Car Wash");
  assert.equal(createRes.data.data.bookingStatus, "pending_payment");
  assert.equal(createRes.data.data.paymentStatus, "pending");
  assert.equal(createRes.data.data.vehicleInfo.brand, "Toyota");
  assert.equal(createRes.data.data.statusHistory.length, 1);
  const booking1Id = createRes.data.data._id.toString();

  // 7. Prevent duplicate slot booking for the same branch, date, and time
  const dupSlot = await requestJson(app, "/api/v1/bookings", {
    method: "POST",
    token: c2Token,
    body: {
      branchId: branch1Id,
      serviceId,
      vehicleInfo: {
        brand: "Honda",
        model: "Civic",
        registrationNumber: "DHAKA-KHA-5678",
      },
      customerName: "Customer Two",
      phone: "01812345678",
      bookingDate: "2026-12-21",
      bookingTime: "09:00",
      address: "Dhaka",
    },
  });
  assert.equal(dupSlot.status, 409);

  // Customer Two CAN book the 10:00 slot
  const booking2Res = await requestJson(app, "/api/v1/bookings", {
    method: "POST",
    token: c2Token,
    body: {
      branchId: branch1Id,
      serviceId,
      vehicleInfo: {
        brand: "Honda",
        model: "Civic",
        registrationNumber: "DHAKA-KHA-5678",
      },
      customerName: "Customer Two",
      phone: "01812345678",
      bookingDate: "2026-12-21",
      bookingTime: "10:00",
      address: "Dhaka",
    },
  });
  assert.equal(booking2Res.status, 201);
  const booking2Id = booking2Res.data.data._id.toString();

  // 8. Branch booking management & cross-branch isolation
  const b1List = await requestJson(app, "/api/v1/bookings/branch", {
    token: b1Token,
  });
  assert.equal(b1List.status, 200);
  assert.equal(b1List.data.totalBookings, 2);

  const b2List = await requestJson(app, "/api/v1/bookings/branch", {
    token: b2Token,
  });
  assert.equal(b2List.status, 200);
  assert.equal(b2List.data.totalBookings, 0);

  const b2StatusAttempt = await requestJson(
    app,
    `/api/v1/bookings/${booking1Id}/status`,
    {
      method: "PATCH",
      token: b2Token,
      body: { bookingStatus: "confirmed" },
    },
  );
  assert.equal(b2StatusAttempt.status, 404);

  // 9. Status workflow: pending_payment -> confirmed -> in_progress -> completed
  const custStatusAttempt = await requestJson(
    app,
    `/api/v1/bookings/${booking1Id}/status`,
    {
      method: "PATCH",
      token: c1Token,
      body: { bookingStatus: "confirmed" },
    },
  );
  assert.equal(custStatusAttempt.status, 403);

  const invalidJump = await requestJson(
    app,
    `/api/v1/bookings/${booking1Id}/status`,
    {
      method: "PATCH",
      token: b1Token,
      body: { bookingStatus: "completed" },
    },
  );
  assert.equal(invalidJump.status, 400);

  const confirmRes = await requestJson(
    app,
    `/api/v1/bookings/${booking1Id}/status`,
    {
      method: "PATCH",
      token: b1Token,
      body: { bookingStatus: "confirmed", note: "Slot confirmed" },
    },
  );
  assert.equal(confirmRes.status, 200);
  assert.equal(confirmRes.data.data.bookingStatus, "confirmed");
  assert.equal(confirmRes.data.data.paymentStatus, "pending");
  assert.equal(confirmRes.data.data.statusHistory.length, 2);

  await requestJson(app, `/api/v1/bookings/${booking1Id}/status`, {
    method: "PATCH",
    token: b1Token,
    body: { bookingStatus: "in_progress" },
  });

  // Customer cannot cancel an in_progress booking
  const cancelInProgress = await requestJson(
    app,
    `/api/v1/bookings/${booking1Id}/cancel`,
    {
      method: "PATCH",
      token: c1Token,
      body: { reason: "Changed mind" },
    },
  );
  assert.equal(cancelInProgress.status, 400);

  const completeRes = await requestJson(
    app,
    `/api/v1/bookings/${booking1Id}/status`,
    {
      method: "PATCH",
      token: b1Token,
      body: { bookingStatus: "completed" },
    },
  );
  assert.equal(completeRes.status, 200);
  assert.equal(completeRes.data.data.bookingStatus, "completed");

  // 10. Customer cancels booking2 and frees up the 10:00 slot
  const cancelRes = await requestJson(
    app,
    `/api/v1/bookings/${booking2Id}/cancel`,
    {
      method: "PATCH",
      token: c2Token,
      body: { reason: "Schedule conflict" },
    },
  );
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.data.bookingStatus, "cancelled");

  // 10:00 slot is available again after cancellation
  const slotsAfterCancel = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/availability?date=2026-12-21`,
  );
  assert.equal(slotsAfterCancel.data.data.slots[1].time, "10:00");
  assert.equal(slotsAfterCancel.data.data.slots[1].available, true);

  // 11. Admin booking management & statistics
  const adminList = await requestJson(
    app,
    `/api/v1/bookings?branchId=${branch1Id}`,
    { token: adminToken },
  );
  assert.equal(adminList.status, 200);
  assert.equal(adminList.data.totalBookings, 2);

  const branchStats = await requestJson(app, "/api/v1/bookings/stats", {
    token: b1Token,
  });
  assert.equal(branchStats.status, 200);
  assert.equal(branchStats.data.data.totalBookings, 2);
  assert.equal(branchStats.data.data.completedBookings, 1);
  assert.equal(branchStats.data.data.cancelledBookings, 1);
  assert.equal(branchStats.data.data.totalRevenue, 850);

  const serviceStats = await requestJson(
    app,
    "/api/v1/bookings/service-stats",
    { token: adminToken },
  );
  assert.equal(serviceStats.status, 200);
  assert.equal(serviceStats.data.data.length, 1);
  assert.equal(serviceStats.data.data[0]._id, "Premium Car Wash");
  assert.equal(serviceStats.data.data[0].totalBookings, 2);

  // 12. Delete vehicle
  const delVehicle = await requestJson(app, `/api/v1/vehicles/${vehicle1Id}`, {
    method: "DELETE",
    token: c1Token,
  });
  assert.equal(delVehicle.status, 200);
});

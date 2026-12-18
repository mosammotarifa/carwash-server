const test = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-key";

const { createApp } = require("../index");
const { InMemoryCollection, createInMemoryDb, requestJson } = require("./helpers");

const setupBranchTestEnv = async () => {
  const adminPassword = await bcrypt.hash("admin123", 10);
  const service1Id = new ObjectId();
  const service2Id = new ObjectId();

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
        _id: service1Id,
        name: "Basic Car Wash",
        description: "Exterior hand wash",
        price: 300,
        duration: 30,
        category: "Exterior",
        image: "/services/basic-wash.jpg",
        isActive: true,
      },
      {
        _id: service2Id,
        name: "Premium Car Wash",
        description: "Complete wash and vacuum",
        price: 700,
        duration: 60,
        category: "Premium",
        image: "/services/premium-wash.jpg",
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

  await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: { name: "Bob", email: "bob@example.com", password: "password123" },
  });
  const custLogin = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "bob@example.com", password: "password123" },
  });
  const customerToken = custLogin.data.data.token;

  const branch1Account = await requestJson(app, "/api/v1/users/branch", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Dhanmondi Account",
      email: "dhanmondi@carwash.com",
      password: "branch123",
    },
  });
  const branch2Account = await requestJson(app, "/api/v1/users/branch", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Gulshan Account",
      email: "gulshan@carwash.com",
      password: "branch123",
    },
  });

  return {
    app,
    db,
    adminToken,
    customerToken,
    branch1UserId: branch1Account.data.data.userId,
    branch2UserId: branch2Account.data.data.userId,
    service1Id: service1Id.toString(),
    service2Id: service2Id.toString(),
  };
};

test("Phase 4 Branch CRUD, Activation, Ownership, Nearby Search, Services, and Availability", async () => {
  const {
    app,
    db,
    adminToken,
    customerToken,
    branch1UserId,
    branch2UserId,
    service1Id,
    service2Id,
  } = await setupBranchTestEnv();

  // 1. Validation & admin-only branch creation
  const badBranch = await requestJson(app, "/api/v1/branches", {
    method: "POST",
    token: adminToken,
    body: { name: "" },
  });
  assert.equal(badBranch.status, 400);

  const custCreate = await requestJson(app, "/api/v1/branches", {
    method: "POST",
    token: customerToken,
    body: {
      name: "Unauthorized Branch",
      phone: "01711111111",
      email: "unauth@carwash.com",
      address: "Road 1",
      city: "Dhaka",
      area: "Banani",
      location: { coordinates: [90.4, 23.79] },
    },
  });
  assert.equal(custCreate.status, 403);

  // Create Dhanmondi Branch (near 90.3742, 23.7461)
  const branch1Res = await requestJson(app, "/api/v1/branches", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Dhanmondi Wash Hub",
      description: "Flagship Dhanmondi branch",
      phone: "01711111111",
      email: "hub.dhanmondi@carwash.com",
      address: "House 12, Road 5",
      city: "Dhaka",
      area: "Dhanmondi",
      postalCode: "1205",
      location: { coordinates: [90.3742, 23.7461] },
      ownerName: "Karim",
      userId: branch1UserId,
    },
  });
  assert.equal(branch1Res.status, 201);
  assert.equal(branch1Res.data.data.slug, "dhanmondi-wash-hub");
  const branch1Id = branch1Res.data.data._id.toString();

  // Duplicate slug rejected
  const dupSlugRes = await requestJson(app, "/api/v1/branches", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Dhanmondi Wash Hub",
      phone: "01711111112",
      email: "dup@carwash.com",
      address: "House 15",
      city: "Dhaka",
      area: "Dhanmondi",
      location: { coordinates: [90.375, 23.747] },
    },
  });
  assert.equal(dupSlugRes.status, 409);

  // Create Gulshan Branch (~6km away: 90.4125, 23.7925)
  const branch2Res = await requestJson(app, "/api/v1/branches", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Gulshan Express Wash",
      phone: "01722222222",
      email: "hub.gulshan@carwash.com",
      address: "Plot 44, Avenue 1",
      city: "Dhaka",
      area: "Gulshan",
      location: { coordinates: [90.4125, 23.7925] },
      userId: branch2UserId,
    },
  });
  assert.equal(branch2Res.status, 201);
  const branch2Id = branch2Res.data.data._id.toString();

  // Login as branch1 and branch2 now that branchId is linked
  const b1Login = await requestJson(app, "/api/v1/users/branch/login", {
    method: "POST",
    body: { email: "dhanmondi@carwash.com", password: "branch123" },
  });
  assert.equal(b1Login.status, 200);
  assert.equal(b1Login.data.data.branchId, branch1Id);
  const branch1Token = b1Login.data.data.token;

  const b2Login = await requestJson(app, "/api/v1/users/branch/login", {
    method: "POST",
    body: { email: "gulshan@carwash.com", password: "branch123" },
  });
  const branch2Token = b2Login.data.data.token;

  // 2. Public listing, search, city/area filter, single branch details
  const listByArea = await requestJson(
    app,
    "/api/v1/branches?city=dhaka&area=dhanmondi",
  );
  assert.equal(listByArea.status, 200);
  assert.equal(listByArea.data.totalBranches, 1);
  assert.equal(listByArea.data.data[0].name, "Dhanmondi Wash Hub");

  const singleBranch = await requestJson(app, `/api/v1/branches/${branch1Id}`);
  assert.equal(singleBranch.status, 200);
  assert.equal(singleBranch.data.data.slug, "dhanmondi-wash-hub");

  // 3. Branch ownership authorization on updates
  const crossBranchUpdate = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}`,
    {
      method: "PATCH",
      token: branch2Token,
      body: { phone: "01999999999" },
    },
  );
  assert.equal(crossBranchUpdate.status, 403);

  const ownerUpdate = await requestJson(app, `/api/v1/branches/${branch1Id}`, {
    method: "PATCH",
    token: branch1Token,
    body: { description: "Updated by branch owner", phone: "01733333333" },
  });
  assert.equal(ownerUpdate.status, 200);
  assert.equal(ownerUpdate.data.data.phone, "01733333333");

  // 4. Nearby branch search (ordered closest first)
  const badNearby = await requestJson(app, "/api/v1/branches/nearby?lng=999&lat=23");
  assert.equal(badNearby.status, 400);

  const nearbyRes = await requestJson(
    app,
    "/api/v1/branches/nearby?lng=90.375&lat=23.746&maxDistance=15000",
  );
  assert.equal(nearbyRes.status, 200);
  assert.equal(nearbyRes.data.count, 2);
  assert.equal(nearbyRes.data.data[0]._id.toString(), branch1Id);
  assert.equal(nearbyRes.data.data[1]._id.toString(), branch2Id);
  assert.ok(nearbyRes.data.data[0].distanceMeters < nearbyRes.data.data[1].distanceMeters);

  // 5. Branch activation / deactivation
  const branchDeactivateAttempt = await requestJson(
    app,
    `/api/v1/branches/${branch2Id}/status`,
    {
      method: "PATCH",
      token: branch2Token,
      body: { isActive: false },
    },
  );
  assert.equal(branchDeactivateAttempt.status, 403);

  const deactivateBranch2 = await requestJson(
    app,
    `/api/v1/branches/${branch2Id}/status`,
    {
      method: "PATCH",
      token: adminToken,
      body: { isActive: false },
    },
  );
  assert.equal(deactivateBranch2.status, 200);
  assert.equal(deactivateBranch2.data.data.isActive, false);

  // Deactivated branch hidden from public listing, nearby, and single lookup
  const publicAfterDeactivate = await requestJson(app, "/api/v1/branches");
  assert.equal(publicAfterDeactivate.data.totalBranches, 1);

  const publicInactiveSingle = await requestJson(
    app,
    `/api/v1/branches/${branch2Id}`,
  );
  assert.equal(publicInactiveSingle.status, 404);

  const adminAllBranches = await requestJson(
    app,
    "/api/v1/branches?includeInactive=true",
    { token: adminToken },
  );
  assert.equal(adminAllBranches.data.totalBranches, 2);

  // Re-activate branch 2
  await requestJson(app, `/api/v1/branches/${branch2Id}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { isActive: true },
  });

  // 6. Branch-specific services (add, override price, toggle availability, delete)
  const crossServiceAdd = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/services`,
    {
      method: "POST",
      token: branch2Token,
      body: { serviceId: service1Id, price: 350 },
    },
  );
  assert.equal(crossServiceAdd.status, 403);

  const addService1 = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/services`,
    {
      method: "POST",
      token: branch1Token,
      body: { serviceId: service1Id, price: 350, isAvailable: true },
    },
  );
  assert.equal(addService1.status, 201);

  const addService2 = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/services`,
    {
      method: "POST",
      token: branch1Token,
      body: { serviceId: service2Id, price: 750, isAvailable: false },
    },
  );
  assert.equal(addService2.status, 201);

  const publicBranchServices = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/services`,
  );
  assert.equal(publicBranchServices.status, 200);
  assert.equal(publicBranchServices.data.data.length, 1);
  assert.equal(publicBranchServices.data.data[0].price, 350);
  assert.equal(publicBranchServices.data.data[0].basePrice, 300);

  const ownerBranchServices = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/services?includeUnavailable=true`,
    { token: branch1Token },
  );
  assert.equal(ownerBranchServices.data.data.length, 2);

  const patchBranchService = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/services/${service2Id}`,
    {
      method: "PATCH",
      token: branch1Token,
      body: { isAvailable: true, price: 720 },
    },
  );
  assert.equal(patchBranchService.status, 200);
  assert.equal(patchBranchService.data.data.price, 720);

  const removeBranchService = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/services/${service2Id}`,
    {
      method: "DELETE",
      token: branch1Token,
    },
  );
  assert.equal(removeBranchService.status, 200);

  // 7. Branch availability, operating hours, holidays, and slot occupancy
  const badSchedule = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/availability`,
    {
      method: "PUT",
      token: branch1Token,
      body: {
        weeklySchedule: [
          { day: 1, isOpen: true, openTime: "18:00", closeTime: "09:00" },
        ],
      },
    },
  );
  assert.equal(badSchedule.status, 400);

  const crossAvailability = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/availability`,
    {
      method: "PUT",
      token: branch2Token,
      body: {
        weeklySchedule: [
          { day: 1, isOpen: true, openTime: "09:00", closeTime: "11:00" },
        ],
      },
    },
  );
  assert.equal(crossAvailability.status, 403);

  // 2026-12-21 is Monday (day 1), 2026-12-25 is Friday (day 5, holiday), 2026-12-20 is Sunday (day 0, closed)
  const setSchedule = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/availability`,
    {
      method: "PUT",
      token: branch1Token,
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
          {
            day: 5,
            isOpen: true,
            openTime: "09:00",
            closeTime: "12:00",
            slotDurationMinutes: 60,
            maxConcurrentBookings: 2,
          },
        ],
        holidays: ["2026-12-25"],
      },
    },
  );
  assert.equal(setSchedule.status, 200);

  // Seed an existing active booking on 2026-12-21 at 09:00
  await db.collection("booking").insertOne({
    branchId: branch1Id,
    bookingDate: "2026-12-21",
    bookingTime: "09:00",
    status: "confirmed",
    bookingStatus: "confirmed",
  });

  const mondaySlots = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/availability?date=2026-12-21`,
  );
  assert.equal(mondaySlots.status, 200);
  assert.equal(mondaySlots.data.data.isOpen, true);
  assert.deepEqual(mondaySlots.data.data.slots, [
    {
      time: "09:00",
      bookedCount: 1,
      maxConcurrentBookings: 1,
      available: false,
    },
    {
      time: "10:00",
      bookedCount: 0,
      maxConcurrentBookings: 1,
      available: true,
    },
  ]);

  const holidayRes = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/availability?date=2026-12-25`,
  );
  assert.equal(holidayRes.status, 200);
  assert.equal(holidayRes.data.data.isOpen, false);
  assert.equal(holidayRes.data.data.reason, "Holiday");

  const sundayRes = await requestJson(
    app,
    `/api/v1/branches/${branch1Id}/availability?date=2026-12-20`,
  );
  assert.equal(sundayRes.status, 200);
  assert.equal(sundayRes.data.data.isOpen, false);
  assert.equal(sundayRes.data.data.reason, "Closed");

  // 8. Admin-only branch deletion cleans up related branch services and availability
  const branchDeleteUnauthorized = await requestJson(
    app,
    `/api/v1/branches/${branch2Id}`,
    {
      method: "DELETE",
      token: branch2Token,
    },
  );
  assert.equal(branchDeleteUnauthorized.status, 403);

  const deleteBranch2 = await requestJson(app, `/api/v1/branches/${branch2Id}`, {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(deleteBranch2.status, 200);

  const afterDelete = await requestJson(app, `/api/v1/branches/${branch2Id}`);
  assert.equal(afterDelete.status, 404);
});

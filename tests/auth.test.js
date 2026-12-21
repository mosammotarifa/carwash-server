const test = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-key";

const { createApp } = require("../index");
const { InMemoryCollection, createInMemoryDb, requestJson } = require("./helpers");

const createMockDb = async () => {
  const adminPassword = await bcrypt.hash("admin123", 10);
  const adminId = new ObjectId();
  const branchOneId = new ObjectId().toString();
  const branchTwoId = new ObjectId().toString();

  const db = createInMemoryDb({
    users: new InMemoryCollection([
      {
        _id: adminId,
        name: "Platform Admin",
        email: "admin@carwash.com",
        password: adminPassword,
        role: "admin",
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]),
    services: new InMemoryCollection([]),
    booking: new InMemoryCollection([
      {
        _id: new ObjectId(),
        userId: "other-customer",
        branchId: branchOneId,
        serviceName: "Basic Car Wash",
        customerName: "Branch1 Customer",
        price: 300,
        status: "pending",
        createdAt: new Date(),
      },
      {
        _id: new ObjectId(),
        userId: "another-customer",
        branchId: branchTwoId,
        serviceName: "Premium Car Wash",
        customerName: "Branch2 Customer",
        price: 700,
        status: "completed",
        createdAt: new Date(),
      },
    ]),
  });

  return { adminId: adminId.toString(), branchOneId, branchTwoId, db };
};

test("Phase 2 Auth, Roles, Branch Accounts, Profile, Password, Status, and RBAC", async () => {
  const { db, adminId, branchOneId } = await createMockDb();
  const app = createApp(db);

  // 1. Customer registration assigns default "customer" role and validates input
  const badReg = await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: { name: "", email: "not-an-email", password: "123" },
  });
  assert.equal(badReg.status, 400);

  const custReg = await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: {
      name: "Alice Customer",
      email: "Alice@Example.com",
      password: "password123",
      phone: "01712345678",
    },
  });
  assert.equal(custReg.status, 201);
  assert.equal(custReg.data.data.role, "customer");
  assert.equal(custReg.data.data.email, "alice@example.com");
  const customerId = custReg.data.data.userId;

  const dupReg = await requestJson(app, "/api/v1/users/register", {
    method: "POST",
    body: {
      name: "Alice Duplicate",
      email: "alice@example.com",
      password: "password123",
    },
  });
  assert.equal(dupReg.status, 409);

  // 2. Customer login works on /api/v1/users/login and fails on /branch/login
  const custLogin = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "alice@example.com", password: "password123" },
  });
  assert.equal(custLogin.status, 200);
  assert.equal(custLogin.data.data.role, "customer");
  const customerToken = custLogin.data.data.token;

  const custOnBranchLogin = await requestJson(app, "/api/v1/users/branch/login", {
    method: "POST",
    body: { email: "alice@example.com", password: "password123" },
  });
  assert.equal(custOnBranchLogin.status, 403);

  // 3. Admin login & secure admin-only branch account creation
  const adminLogin = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "admin@carwash.com", password: "admin123" },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.data.role, "admin");
  const adminToken = adminLogin.data.data.token;

  const custCreateBranch = await requestJson(app, "/api/v1/users/branch", {
    method: "POST",
    token: customerToken,
    body: {
      name: "Unauthorized Branch",
      email: "b1@carwash.com",
      password: "branch123",
    },
  });
  assert.equal(custCreateBranch.status, 403);

  const createBranchRes = await requestJson(app, "/api/v1/users/branch", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Dhanmondi Branch",
      email: "dhanmondi@carwash.com",
      password: "branch123",
      branchId: branchOneId,
    },
  });
  assert.equal(createBranchRes.status, 201);
  assert.equal(createBranchRes.data.data.role, "branch");
  assert.equal(createBranchRes.data.data.branchId, branchOneId);

  // 4. Branch authentication
  const branchLogin = await requestJson(app, "/api/v1/users/branch/login", {
    method: "POST",
    body: { email: "dhanmondi@carwash.com", password: "branch123" },
  });
  assert.equal(branchLogin.status, 200);
  assert.equal(branchLogin.data.data.role, "branch");
  const branchToken = branchLogin.data.data.token;

  // 5. Profile retrieval & update (cannot escalate role)
  const profileGet = await requestJson(app, "/api/v1/users/profile", {
    token: customerToken,
  });
  assert.equal(profileGet.status, 200);
  assert.equal(profileGet.data.data.email, "alice@example.com");

  const profileUpdate = await requestJson(app, "/api/v1/users/profile", {
    method: "PATCH",
    token: customerToken,
    body: { name: "Alice Updated", role: "admin", isActive: false },
  });
  assert.equal(profileUpdate.status, 200);
  assert.equal(profileUpdate.data.data.name, "Alice Updated");
  assert.equal(profileUpdate.data.data.role, "customer");
  assert.equal(profileUpdate.data.data.isActive, true);

  // 6. Password change
  const wrongPass = await requestJson(app, "/api/v1/users/change-password", {
    method: "PATCH",
    token: customerToken,
    body: { currentPassword: "wrongpassword", newPassword: "newpassword123" },
  });
  assert.equal(wrongPass.status, 401);

  const changePass = await requestJson(app, "/api/v1/users/change-password", {
    method: "PATCH",
    token: customerToken,
    body: { currentPassword: "password123", newPassword: "newpassword123" },
  });
  assert.equal(changePass.status, 200);

  const loginWithNewPass = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "alice@example.com", password: "newpassword123" },
  });
  assert.equal(loginWithNewPass.status, 200);

  // 7. Account deactivation blocks both existing tokens and new logins; reactivation restores
  const selfDeactivate = await requestJson(
    app,
    `/api/v1/users/${adminId}/status`,
    {
      method: "PATCH",
      token: adminToken,
      body: { isActive: false },
    },
  );
  assert.equal(selfDeactivate.status, 400);

  const deactivateCust = await requestJson(
    app,
    `/api/v1/users/${customerId}/status`,
    {
      method: "PATCH",
      token: adminToken,
      body: { isActive: false },
    },
  );
  assert.equal(deactivateCust.status, 200);
  assert.equal(deactivateCust.data.data.isActive, false);

  const blockedTokenRes = await requestJson(app, "/api/v1/users/profile", {
    token: customerToken,
  });
  assert.equal(blockedTokenRes.status, 403);

  const blockedLoginRes = await requestJson(app, "/api/v1/users/login", {
    method: "POST",
    body: { email: "alice@example.com", password: "newpassword123" },
  });
  assert.equal(blockedLoginRes.status, 403);

  const reactivateCust = await requestJson(
    app,
    `/api/v1/users/${customerId}/status`,
    {
      method: "PATCH",
      token: adminToken,
      body: { isActive: true },
    },
  );
  assert.equal(reactivateCust.status, 200);
  assert.equal(reactivateCust.data.data.isActive, true);

  // 8. Admin listing with role filter & single user lookup
  const listBranches = await requestJson(app, "/api/v1/users?role=branch", {
    token: adminToken,
  });
  assert.equal(listBranches.status, 200);
  assert.equal(listBranches.data.totalUsers, 1);
  assert.equal(listBranches.data.data[0].role, "branch");

  const singleUser = await requestJson(app, `/api/v1/users/${customerId}`, {
    token: adminToken,
  });
  assert.equal(singleUser.status, 200);
  assert.equal(singleUser.data.data.email, "alice@example.com");
  assert.equal(singleUser.data.data.password, undefined);

  // 9. RBAC & isolation checks across services and bookings
  const adminCreateService = await requestJson(app, "/api/v1/services", {
    method: "POST",
    token: adminToken,
    body: { name: "Wax", description: "Body wax", price: 400 },
  });
  assert.equal(adminCreateService.status, 403);

  const customerCreateService = await requestJson(app, "/api/v1/services", {
    method: "POST",
    token: customerToken,
    body: { name: "Wax", description: "Body wax", price: 400 },
  });
  assert.equal(customerCreateService.status, 403);

  const branchCreateService = await requestJson(app, "/api/v1/services", {
    method: "POST",
    token: branchToken,
    body: { name: "Wax", description: "Body wax", price: 400 },
  });
  assert.equal(branchCreateService.status, 201);
  const createdServiceId = branchCreateService.data.data._id.toString();

  // Admin can edit, manage status, and delete services (but not create)
  const adminUpdateService = await requestJson(
    app,
    `/api/v1/services/${createdServiceId}`,
    {
      method: "PATCH",
      token: adminToken,
      body: { name: "Wax Pro", price: 450 },
    },
  );
  assert.equal(adminUpdateService.status, 200);
  assert.equal(adminUpdateService.data.data.name, "Wax Pro");

  const adminStatusService = await requestJson(
    app,
    `/api/v1/services/${createdServiceId}/status`,
    {
      method: "PATCH",
      token: adminToken,
      body: { isActive: false },
    },
  );
  assert.equal(adminStatusService.status, 200);
  assert.equal(adminStatusService.data.data.isActive, false);

  const customerDeleteService = await requestJson(
    app,
    `/api/v1/services/${createdServiceId}`,
    {
      method: "DELETE",
      token: customerToken,
    },
  );
  assert.equal(customerDeleteService.status, 403);

  const adminDeleteService = await requestJson(
    app,
    `/api/v1/services/${createdServiceId}`,
    {
      method: "DELETE",
      token: adminToken,
    },
  );
  assert.equal(adminDeleteService.status, 200);

  const branchBookings = await requestJson(app, "/api/v1/bookings", {
    token: branchToken,
  });
  assert.equal(branchBookings.status, 200);
  assert.equal(branchBookings.data.totalBookings, 1);
  assert.equal(branchBookings.data.data[0].branchId, branchOneId);

  const adminBookings = await requestJson(app, "/api/v1/bookings", {
    token: adminToken,
  });
  assert.equal(adminBookings.status, 200);
  assert.equal(adminBookings.data.totalBookings, 2);

  const customerMyBookings = await requestJson(app, "/api/v1/bookings/my", {
    token: customerToken,
  });
  assert.equal(customerMyBookings.status, 200);
  assert.equal(customerMyBookings.data.totalBookings, 0);

  // Legacy route mount still works
  const legacyUsers = await requestJson(app, "/users/profile", {
    token: customerToken,
  });
  assert.equal(legacyUsers.status, 200);

  // Public routes must NOT fail when sent stale/invalid Bearer tokens
  const publicServicesWithBadToken = await requestJson(app, "/api/v1/services", {
    token: "invalid.stale.jwt.token",
  });
  assert.equal(publicServicesWithBadToken.status, 200);

  const publicBranchesWithNullToken = await requestJson(app, "/api/v1/branches", {
    token: "null",
  });
  assert.equal(publicBranchesWithNullToken.status, 200);
});

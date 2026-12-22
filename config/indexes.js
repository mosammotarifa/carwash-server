const { getBranchCollection } = require("../models/branch.models");
const { getBranchServiceCollection } = require("../models/branchService.models");
const { getAvailabilityCollection } = require("../models/availability.models");
const { getUserCollection } = require("../models/user.models");
const { getBookingCollection } = require("../models/booking.models");
const { getVehicleCollection } = require("../models/vehicle.models");
const { getPaymentCollection } = require("../models/payment.models");
const { getReviewCollection } = require("../models/review.models");
const { getNotificationCollection } = require("../models/notification.models");
const { getCategoryCollection } = require("../models/category.models");

/**
 * Ensures MongoDB indexes exist for geospatial branch discovery, unique slugs,
 * branch-service mappings, availability schedules, vehicles, bookings, and users.
 */
const ensureDatabaseIndexes = async (db) => {
  const branches = getBranchCollection(db);
  const branchServices = getBranchServiceCollection(db);
  const availability = getAvailabilityCollection(db);
  const users = getUserCollection(db);
  const bookings = getBookingCollection(db);
  const vehicles = getVehicleCollection(db);
  const payments = getPaymentCollection(db);
  const reviews = getReviewCollection(db);
  const notifications = getNotificationCollection(db);
  const categories = getCategoryCollection(db);

  const paymentIndexes = await payments.listIndexes().toArray();
  const legacyCheckoutSessionIndex = paymentIndexes.find(
    (index) =>
      index.unique &&
      index.sparse &&
      !index.partialFilterExpression &&
      Object.keys(index.key || {}).length === 1 &&
      index.key.checkoutSessionId === 1,
  );
  if (legacyCheckoutSessionIndex) {
    await payments.dropIndex(legacyCheckoutSessionIndex.name);
  }

  await Promise.all([
    branches.createIndex({ location: "2dsphere" }),
    branches.createIndex({ slug: 1 }, { unique: true }),
    branches.createIndex({ city: 1, area: 1, isActive: 1 }),
    branchServices.createIndex({ branchId: 1, serviceId: 1 }, { unique: true }),
    availability.createIndex({ branchId: 1 }, { unique: true }),
    users.createIndex({ email: 1 }, { unique: true }),
    vehicles.createIndex({ userId: 1, createdAt: -1 }),
    bookings.createIndex({ userId: 1, createdAt: -1 }),
    bookings.createIndex({ branchId: 1, createdAt: -1 }),
    bookings.createIndex(
      { branchId: 1, bookingDate: 1, bookingTime: 1, slotNumber: 1 },
      {
        unique: true,
        partialFilterExpression: {
          bookingStatus: {
            $in: ["pending_payment", "confirmed", "in_progress"],
          },
        },
      },
    ),
    payments.createIndex(
      { checkoutSessionId: 1 },
      {
        unique: true,
        partialFilterExpression: { checkoutSessionId: { $type: "string" } },
      },
    ),
    payments.createIndex(
      { stripeEventId: 1 },
      { unique: true, sparse: true },
    ),
    payments.createIndex({ bookingId: 1, status: 1 }),
    payments.createIndex({ userId: 1, createdAt: -1 }),
    payments.createIndex({ branchId: 1, createdAt: -1 }),
    payments.createIndex(
      { bookingId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: "paid" },
      },
    ),
    reviews.createIndex({ bookingId: 1 }, { unique: true }),
    reviews.createIndex({ branchId: 1, createdAt: -1 }),
    reviews.createIndex({ serviceId: 1, createdAt: -1 }),
    notifications.createIndex({ userId: 1, createdAt: -1 }),
    categories.createIndex({ slug: 1 }, { unique: true }),
  ]);
};

module.exports = { ensureDatabaseIndexes };

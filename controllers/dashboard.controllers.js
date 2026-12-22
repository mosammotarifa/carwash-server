const { ObjectId } = require("mongodb");
const { getUserCollection } = require("../models/user.models");
const { getBranchCollection } = require("../models/branch.models");
const {
  getBookingCollection,
  BOOKING_STATUSES,
} = require("../models/booking.models");
const {
  getPaymentCollection,
  PAYMENT_STATUSES,
} = require("../models/payment.models");
const {
  syncPendingStripePayments,
  backfillBookingPayments,
} = require("./payment.controllers");
const { ROLES } = require("../utils/constants");

const getTodayIsoDate = () => new Date().toISOString().slice(0, 10);

const isTodayBooking = (booking, today) => {
  if (booking.bookingDate) {
    return booking.bookingDate === today;
  }
  if (booking.createdAt) {
    return new Date(booking.createdAt).toISOString().slice(0, 10) === today;
  }
  return false;
};

const summarizePopularServices = (bookings, limit = 5) => {
  const counts = new Map();
  for (const b of bookings) {
    const key = b.serviceName || "Unknown Service";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([serviceName, totalBookings]) => ({ serviceName, totalBookings }))
    .sort((a, b) => b.totalBookings - a.totalBookings)
    .slice(0, limit);
};

const getAdminDashboard = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const userCollection = getUserCollection(db);
    const branchCollection = getBranchCollection(db);
    const bookingCollection = getBookingCollection(db);
    const paymentCollection = getPaymentCollection(db);

    const today = getTodayIsoDate();

    await syncPendingStripePayments({ app: req.app, db });
    await backfillBookingPayments({ db });

    const [
      totalCustomers,
      allBranches,
      allBookings,
      paidPayments,
      recentBookings,
    ] = await Promise.all([
      userCollection.countDocuments({
        role: { $in: [ROLES.CUSTOMER, "user"] },
      }),
      branchCollection.find({}).toArray(),
      bookingCollection.find({}).toArray(),
      paymentCollection.find({ status: PAYMENT_STATUSES.PAID }).toArray(),
      bookingCollection.find({}).sort({ createdAt: -1 }).limit(10).toArray(),
    ]);

    const totalBranches = allBranches.length;
    const activeBranches = allBranches.filter((b) => b.isActive !== false).length;
    const branchNameMap = new Map(
      allBranches.map((b) => [b._id.toString(), b.name]),
    );

    let todaysBookings = 0;
    let completedBookings = 0;
    let cancelledBookings = 0;

    for (const b of allBookings) {
      if (isTodayBooking(b, today)) todaysBookings += 1;
      const status = b.bookingStatus || b.status;
      if (status === BOOKING_STATUSES.COMPLETED) completedBookings += 1;
      if (status === BOOKING_STATUSES.CANCELLED) cancelledBookings += 1;
    }

    let totalVerifiedRevenue = 0;
    const monthlyMap = new Map();
    const branchRevMap = new Map();

    for (const p of paidPayments) {
      const amount = Number(p.amount) || 0;
      totalVerifiedRevenue += amount;

      const paidDate = p.paidAt || p.createdAt;
      if (paidDate) {
        const monthKey = new Date(paidDate).toISOString().slice(0, 7);
        const currentMonth = monthlyMap.get(monthKey) || {
          month: monthKey,
          revenue: 0,
          paymentsCount: 0,
        };
        currentMonth.revenue += amount;
        currentMonth.paymentsCount += 1;
        monthlyMap.set(monthKey, currentMonth);
      }

      const bId = p.branchId || "unassigned";
      const currentBranch = branchRevMap.get(bId) || {
        branchId: bId,
        branchName: branchNameMap.get(bId) || "Unknown Branch",
        revenue: 0,
        paymentsCount: 0,
      };
      currentBranch.revenue += amount;
      currentBranch.paymentsCount += 1;
      branchRevMap.set(bId, currentBranch);
    }

    const monthlyRevenue = Array.from(monthlyMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month),
    );
    const branchWiseRevenue = Array.from(branchRevMap.values()).sort(
      (a, b) => b.revenue - a.revenue,
    );

    res.status(200).send({
      success: true,
      message: "Admin dashboard analytics retrieved successfully",
      data: {
        totalCustomers,
        totalBranches,
        activeBranches,
        totalBookings: allBookings.length,
        todaysBookings,
        completedBookings,
        cancelledBookings,
        totalVerifiedRevenue,
        monthlyRevenue,
        branchWiseRevenue,
        popularServices: summarizePopularServices(allBookings),
        recentBookings,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getBranchDashboard = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const paymentCollection = getPaymentCollection(db);

    const branchId =
      req.user.role === ROLES.ADMIN
        ? req.query.branchId || req.user.branchId
        : req.user.branchId;

    if (!branchId || !ObjectId.isValid(branchId)) {
      return res.status(400).send({
        success: false,
        message: "Valid branchId is required for branch dashboard",
      });
    }

    const today = getTodayIsoDate();

    await syncPendingStripePayments({ app: req.app, db, filter: { branchId } });
    await backfillBookingPayments({ db, filter: { branchId } });

    const [branchBookings, paidPayments, recentBranchBookings] =
      await Promise.all([
        bookingCollection.find({ branchId }).toArray(),
        paymentCollection
          .find({ branchId, status: PAYMENT_STATUSES.PAID })
          .toArray(),
        bookingCollection
          .find({ branchId })
          .sort({ createdAt: -1 })
          .limit(10)
          .toArray(),
      ]);

    let todaysBookings = 0;
    let pendingBookings = 0;
    let completedBookings = 0;

    for (const b of branchBookings) {
      if (isTodayBooking(b, today)) todaysBookings += 1;
      const status = b.bookingStatus || b.status;
      if (
        status === BOOKING_STATUSES.PENDING_PAYMENT ||
        status === BOOKING_STATUSES.CONFIRMED ||
        status === "pending"
      ) {
        pendingBookings += 1;
      } else if (status === BOOKING_STATUSES.COMPLETED) {
        completedBookings += 1;
      }
    }

    const branchRevenue = paidPayments.reduce(
      (sum, p) => sum + (Number(p.amount) || 0),
      0,
    );

    res.status(200).send({
      success: true,
      message: "Branch dashboard analytics retrieved successfully",
      data: {
        branchId,
        totalBranchBookings: branchBookings.length,
        todaysBookings,
        pendingBookings,
        completedBookings,
        branchRevenue,
        popularBranchServices: summarizePopularServices(branchBookings),
        recentBranchBookings,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getCustomerDashboard = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const paymentCollection = getPaymentCollection(db);

    const userId = req.user.userId;
    const today = getTodayIsoDate();

    await syncPendingStripePayments({ app: req.app, db, filter: { userId } });
    await backfillBookingPayments({ db, filter: { userId } });

    const [bookings, paymentHistory] = await Promise.all([
      bookingCollection.find({ userId }).sort({ createdAt: -1 }).toArray(),
      paymentCollection.find({ userId }).sort({ createdAt: -1 }).limit(10).toArray(),
    ]);

    let upcomingBookings = 0;
    let completedBookings = 0;
    let cancelledBookings = 0;

    for (const b of bookings) {
      const status = b.bookingStatus || b.status;
      if (status === BOOKING_STATUSES.COMPLETED) {
        completedBookings += 1;
      } else if (status === BOOKING_STATUSES.CANCELLED) {
        cancelledBookings += 1;
      } else if (!b.bookingDate || b.bookingDate >= today) {
        upcomingBookings += 1;
      }
    }

    const totalVerifiedSpent = paymentHistory
      .filter((p) => p.status === PAYMENT_STATUSES.PAID)
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    res.status(200).send({
      success: true,
      message: "Customer dashboard analytics retrieved successfully",
      data: {
        totalBookings: bookings.length,
        upcomingBookings,
        completedBookings,
        cancelledBookings,
        totalVerifiedSpent,
        paymentHistory,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAdminDashboard,
  getBranchDashboard,
  getCustomerDashboard,
};

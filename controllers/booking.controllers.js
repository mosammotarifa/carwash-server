const { ObjectId } = require("mongodb");
const {
  getBookingCollection,
  BOOKING_STATUSES,
  PAYMENT_STATUSES,
} = require("../models/booking.models");
const { getBranchCollection } = require("../models/branch.models");
const { getServiceCollection } = require("../models/service.models");
const { getBranchServiceCollection } = require("../models/branchService.models");
const { getAvailabilityCollection } = require("../models/availability.models");
const { getVehicleCollection } = require("../models/vehicle.models");
const {
  ROLES,
  ALLOWED_STATUS_TRANSITIONS,
} = require("../utils/constants");
const { computeDateSlots } = require("../utils/availability");
const {
  NOTIFICATION_TYPES,
  dispatchNotification,
} = require("../utils/notifications");
const {
  syncPendingStripePayments,
  syncBookingPaymentRecord,
} = require("./payment.controllers");

/**
 * Enforces role-based ownership scoping on booking queries:
 * - admin: unrestricted
 * - branch: strictly scoped to its assigned branchId
 * - customer: strictly scoped to its own userId
 */
const buildBookingScopeFilter = (user, baseFilter = {}) => {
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

const resolveSlotReservation = async ({
  db,
  branchId,
  bookingDate,
  bookingTime,
  userId,
  excludeBookingId = null,
}) => {
  const availabilityCollection = getAvailabilityCollection(db);
  const bookingCollection = getBookingCollection(db);

  const availability = await availabilityCollection.findOne({ branchId });
  if (!availability) {
    const err = new Error("Branch availability schedule is not configured");
    err.status = 400;
    throw err;
  }

  const dayAvailability = await computeDateSlots({
    availability,
    bookingCollection,
    branchId,
    date: bookingDate,
    excludeBookingId,
  });

  if (!dayAvailability.isOpen) {
    const err = new Error(
      `Branch is unavailable on ${bookingDate} (${dayAvailability.reason})`,
    );
    err.status = 400;
    throw err;
  }

  const targetSlot = dayAvailability.slots.find((s) => s.time === bookingTime);
  if (!targetSlot) {
    const err = new Error(
      `Time slot ${bookingTime} is outside branch operating slots`,
    );
    err.status = 400;
    throw err;
  }

  const alreadyBookedByUser = targetSlot.bookings.some(
    (b) => b.userId === userId,
  );
  if (alreadyBookedByUser) {
    const err = new Error(
      "You already have an active booking for this branch and time slot",
    );
    err.status = 409;
    throw err;
  }

  if (!targetSlot.available) {
    const err = new Error("Selected time slot is already fully booked");
    err.status = 409;
    throw err;
  }

  const usedNumbers = new Set(
    targetSlot.bookings.map((b) => b.slotNumber).filter(Boolean),
  );
  let slotNumber = 1;
  while (
    usedNumbers.has(slotNumber) &&
    slotNumber <= targetSlot.maxConcurrentBookings
  ) {
    slotNumber += 1;
  }

  return slotNumber;
};

const createBooking = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const branchCollection = getBranchCollection(db);
    const serviceCollection = getServiceCollection(db);
    const branchServiceCollection = getBranchServiceCollection(db);
    const vehicleCollection = getVehicleCollection(db);

    const {
      branchId,
      serviceId,
      vehicleId,
      vehicleInfo: inlineVehicleInfo,
      customerName,
      phone,
      bookingDate,
      bookingTime,
      address,
      notes,
    } = req.body;

    // 1. Validate active branch
    const branch = await branchCollection.findOne({ _id: new ObjectId(branchId) });
    if (!branch || branch.isActive === false) {
      return res.status(404).send({
        success: false,
        message: "Active branch not found",
      });
    }

    // 2. Validate global service & branch-specific service availability/price
    const globalService = await serviceCollection.findOne({
      _id: new ObjectId(serviceId),
    });
    if (!globalService || globalService.isActive === false) {
      return res.status(404).send({
        success: false,
        message: "Active service not found",
      });
    }

    const branchService = await branchServiceCollection.findOne({
      branchId,
      serviceId,
    });
    if (!branchService || branchService.isAvailable !== true) {
      return res.status(400).send({
        success: false,
        message: "Selected service is not available at this branch",
      });
    }

    const serverPrice = Number(branchService.price ?? globalService.price);
    const serverDuration = branchService.duration ?? globalService.duration ?? null;

    // 3. Validate & snapshot vehicle information
    let resolvedVehicleId = null;
    let resolvedVehicleInfo = null;

    if (vehicleId) {
      const vehicle = await vehicleCollection.findOne({
        _id: new ObjectId(vehicleId),
      });
      if (!vehicle) {
        return res.status(404).send({
          success: false,
          message: "Vehicle not found",
        });
      }
      if (
        req.user.role !== ROLES.ADMIN &&
        vehicle.userId !== req.user.userId
      ) {
        return res.status(403).send({
          success: false,
          message: "You can only book with your own vehicle",
        });
      }
      resolvedVehicleId = vehicle._id.toString();
      resolvedVehicleInfo = {
        vehicleName: vehicle.vehicleName,
        brand: vehicle.brand,
        model: vehicle.model,
        ...(vehicle.year !== undefined && { year: vehicle.year }),
        ...(vehicle.color && { color: vehicle.color }),
        registrationNumber: vehicle.registrationNumber,
      };
    } else {
      resolvedVehicleInfo = {
        ...(inlineVehicleInfo.vehicleName && {
          vehicleName: inlineVehicleInfo.vehicleName.trim(),
        }),
        ...(inlineVehicleInfo.brand && { brand: inlineVehicleInfo.brand.trim() }),
        ...(inlineVehicleInfo.model && { model: inlineVehicleInfo.model.trim() }),
        ...(inlineVehicleInfo.year !== undefined && {
          year: Number(inlineVehicleInfo.year),
        }),
        ...(inlineVehicleInfo.color && { color: inlineVehicleInfo.color.trim() }),
        registrationNumber: inlineVehicleInfo.registrationNumber
          .trim()
          .toUpperCase(),
      };
    }

    // 4. Validate branch availability and reserve a free slotNumber
    const slotNumber = await resolveSlotReservation({
      db,
      branchId,
      bookingDate,
      bookingTime,
      userId: req.user.userId,
    });

    const now = new Date();
    const bookingData = {
      userId: req.user.userId,
      branchId,
      branchName: branch.name,
      serviceId,
      branchServiceId: branchService._id.toString(),
      serviceName: branchService.name || globalService.name,
      price: serverPrice,
      duration: serverDuration,
      vehicleId: resolvedVehicleId,
      vehicleInfo: resolvedVehicleInfo,
      customerName: customerName.trim(),
      phone: phone.trim(),
      address: address.trim(),
      notes: notes ? notes.trim() : "",
      bookingDate,
      bookingTime,
      slotNumber,
      bookingStatus: BOOKING_STATUSES.PENDING_PAYMENT,
      status: BOOKING_STATUSES.PENDING_PAYMENT,
      paymentStatus: PAYMENT_STATUSES.PENDING,
      statusHistory: [
        {
          status: BOOKING_STATUSES.PENDING_PAYMENT,
          changedBy: req.user.userId,
          role: req.user.role,
          note: "Booking created",
          changedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    try {
      const result = await bookingCollection.insertOne(bookingData);
      return res.status(201).send({
        success: true,
        message: "Booking created successfully",
        data: {
          _id: result.insertedId,
          ...bookingData,
        },
      });
    } catch (insertError) {
      if (insertError.code === 11000) {
        return res.status(409).send({
          success: false,
          message: "Selected time slot was just booked. Please pick another slot.",
        });
      }
      throw insertError;
    }
  } catch (error) {
    next(error);
  }
};

const getAllBookings = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const search = req.query.search;
    const startDate = req.query.startDate;
    const endDate = req.query.endDate;
    const statusFilter = req.query.bookingStatus || req.query.status;
    const paymentStatus = req.query.paymentStatus;
    const branchIdFilter =
      req.user.role === ROLES.ADMIN ? req.query.branchId : undefined;

    const filter = buildBookingScopeFilter(req.user, {
      ...(branchIdFilter && { branchId: branchIdFilter }),
      ...(statusFilter && {
        $or: [{ bookingStatus: statusFilter }, { status: statusFilter }],
      }),
      ...(paymentStatus && { paymentStatus }),
      ...(search && {
        $or: [
          { serviceName: { $regex: search, $options: "i" } },
          { customerName: { $regex: search, $options: "i" } },
          { branchName: { $regex: search, $options: "i" } },
        ],
      }),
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

    await syncPendingStripePayments({
      app: req.app,
      db,
      filter: buildBookingScopeFilter(req.user, {
        ...(branchIdFilter && { branchId: branchIdFilter }),
      }),
    });

    const totalBookings = await bookingCollection.countDocuments(filter);
    const totalPages = Math.ceil(totalBookings / limit);
    const sort = req.query.sort === "oldest" ? 1 : -1;
    const sortBy = ["price", "customerName", "serviceName", "bookingDate"].includes(
      req.query.sortBy,
    )
      ? req.query.sortBy
      : "createdAt";
    const sortOptions =
      sortBy === "createdAt"
        ? { createdAt: sort }
        : { [sortBy]: sort, createdAt: -1 };

    const result = await bookingCollection
      .find(filter)
      .sort(sortOptions)
      .skip(skip)
      .limit(limit)
      .toArray();

    res.status(200).send({
      success: true,
      message: "Bookings retrieved successfully",
      currentPage: page,
      totalPages,
      totalBookings,
      hasPreviousPage: page > 1,
      hasNextPage: page < totalPages,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getAllBookingById = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid booking ID",
      });
    }
    const filter = buildBookingScopeFilter(req.user, {
      _id: new ObjectId(id),
    });

    await syncPendingStripePayments({
      app: req.app,
      db,
      filter: buildBookingScopeFilter(req.user, { bookingId: id }),
    });

    const result = await bookingCollection.findOne(filter);
    if (!result) {
      return res.status(404).send({
        success: false,
        message: "Booking not found",
      });
    }
    res.status(200).send({
      success: true,
      message: "Booking retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const updateBooking = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const filter = buildBookingScopeFilter(req.user, {
      _id: new ObjectId(id),
    });
    const existing = await bookingCollection.findOne(filter);
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Booking not found",
      });
    }

    const currentStatus = existing.bookingStatus || existing.status;
    const isAdminOrBranch =
      req.user.role === ROLES.ADMIN || req.user.role === ROLES.BRANCH;
    const hasOnlyPaymentStatus =
      req.body.paymentStatus !== undefined &&
      Object.keys(req.body).every((k) => k === "paymentStatus" || k === "note");

    if (
      [BOOKING_STATUSES.COMPLETED, BOOKING_STATUSES.CANCELLED].includes(
        currentStatus,
      ) &&
      !(isAdminOrBranch && hasOnlyPaymentStatus)
    ) {
      return res.status(400).send({
        success: false,
        message: `Cannot modify a ${currentStatus} booking`,
      });
    }

    const updateFields = {};
    for (const field of ["customerName", "phone", "address", "notes"]) {
      if (req.body[field] !== undefined) {
        updateFields[field] = req.body[field].trim();
      }
    }

    const nextDate = req.body.bookingDate || existing.bookingDate;
    const nextTime = req.body.bookingTime || existing.bookingTime;

    if (req.body.bookingDate !== undefined || req.body.bookingTime !== undefined) {
      const slotNumber = await resolveSlotReservation({
        db,
        branchId: existing.branchId,
        bookingDate: nextDate,
        bookingTime: nextTime,
        userId: existing.userId,
        excludeBookingId: existing._id,
      });
      updateFields.bookingDate = nextDate;
      updateFields.bookingTime = nextTime;
      updateFields.slotNumber = slotNumber;
    }

    let updated = existing;
    if (Object.keys(updateFields).length > 0) {
      updateFields.updatedAt = new Date();
      updated = await bookingCollection.findOneAndUpdate(
        filter,
        { $set: updateFields },
        { returnDocument: "after" },
      );
    }

    if (isAdminOrBranch && req.body.paymentStatus !== undefined) {
      updated = await syncBookingPaymentRecord({
        app: req.app,
        db,
        booking: updated,
        nextStatus: req.body.paymentStatus,
        user: req.user,
        note: req.body.note ? req.body.note.trim() : "",
      });
    }

    if (
      Object.keys(updateFields).length === 0 &&
      !(isAdminOrBranch && req.body.paymentStatus !== undefined)
    ) {
      return res.status(400).send({
        success: false,
        message: "No updatable booking fields provided",
      });
    }

    res.status(200).send({
      success: true,
      message: "Booking updated successfully",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const updateBookingStatus = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const { id } = req.params;
    const bookingStatus = req.body.bookingStatus ?? req.body.status;
    const { paymentStatus, note } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const filter = buildBookingScopeFilter(req.user, {
      _id: new ObjectId(id),
    });
    const existing = await bookingCollection.findOne(filter);
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Booking not found",
      });
    }

    let updated = existing;

    if (bookingStatus) {
      const currentStatus =
        existing.bookingStatus ||
        existing.status ||
        BOOKING_STATUSES.PENDING_PAYMENT;
      const allowedNext = ALLOWED_STATUS_TRANSITIONS[currentStatus] || [];

      if (!allowedNext.includes(bookingStatus)) {
        return res.status(400).send({
          success: false,
          message: `Invalid status transition from ${currentStatus} to ${bookingStatus}`,
        });
      }

      const now = new Date();
      const historyEntry = {
        status: bookingStatus,
        changedBy: req.user.userId,
        role: req.user.role,
        note: note ? note.trim() : `Status changed to ${bookingStatus}`,
        changedAt: now,
      };

      const nextHistory = [...(existing.statusHistory || []), historyEntry];

      updated = await bookingCollection.findOneAndUpdate(
        filter,
        {
          $set: {
            bookingStatus,
            status: bookingStatus,
            statusHistory: nextHistory,
            updatedAt: now,
          },
        },
        { returnDocument: "after" },
      );

      const statusNotificationMap = {
        [BOOKING_STATUSES.CONFIRMED]: NOTIFICATION_TYPES.BOOKING_CONFIRMATION,
        [BOOKING_STATUSES.CANCELLED]: NOTIFICATION_TYPES.BOOKING_CANCELLATION,
        [BOOKING_STATUSES.COMPLETED]: NOTIFICATION_TYPES.BOOKING_COMPLETION,
      };
      if (statusNotificationMap[bookingStatus]) {
        await dispatchNotification({
          app: req.app,
          db,
          userId: existing.userId,
          type: statusNotificationMap[bookingStatus],
          context: {
            bookingId: id,
            serviceName: existing.serviceName,
            branchName: existing.branchName,
            bookingDate: existing.bookingDate,
            bookingTime: existing.bookingTime,
          },
        });
      }
    }

    if (paymentStatus) {
      updated = await syncBookingPaymentRecord({
        app: req.app,
        db,
        booking: updated,
        nextStatus: paymentStatus,
        user: req.user,
        note: note ? note.trim() : "",
      });
    }

    res.status(200).send({
      success: true,
      message: "Booking status updated successfully",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const cancelBooking = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const { id } = req.params;
    const { reason } = req.body || {};

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const filter = buildBookingScopeFilter(req.user, {
      _id: new ObjectId(id),
    });
    const existing = await bookingCollection.findOne(filter);
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Booking not found",
      });
    }

    const currentStatus = existing.bookingStatus || existing.status;
    if (currentStatus === BOOKING_STATUSES.COMPLETED) {
      return res.status(400).send({
        success: false,
        message: "Completed bookings cannot be cancelled",
      });
    }
    if (currentStatus === BOOKING_STATUSES.CANCELLED) {
      return res.status(400).send({
        success: false,
        message: "Booking is already cancelled",
      });
    }
    if (
      req.user.role === ROLES.CUSTOMER &&
      currentStatus === BOOKING_STATUSES.IN_PROGRESS
    ) {
      return res.status(400).send({
        success: false,
        message: "Cannot cancel a booking that is already in progress",
      });
    }

    const now = new Date();
    const historyEntry = {
      status: BOOKING_STATUSES.CANCELLED,
      changedBy: req.user.userId,
      role: req.user.role,
      note: reason ? reason.trim() : "Booking cancelled",
      changedAt: now,
    };

    const nextHistory = [...(existing.statusHistory || []), historyEntry];

    const updated = await bookingCollection.findOneAndUpdate(
      filter,
      {
        $set: {
          bookingStatus: BOOKING_STATUSES.CANCELLED,
          status: BOOKING_STATUSES.CANCELLED,
          cancellationReason: reason ? reason.trim() : "",
          cancelledAt: now,
          statusHistory: nextHistory,
          updatedAt: now,
        },
      },
      { returnDocument: "after" },
    );

    await dispatchNotification({
      app: req.app,
      db,
      userId: existing.userId,
      type: NOTIFICATION_TYPES.BOOKING_CANCELLATION,
      context: {
        bookingId: id,
        serviceName: existing.serviceName,
        branchName: existing.branchName,
        bookingDate: existing.bookingDate,
        bookingTime: existing.bookingTime,
      },
    });

    res.status(200).send({
      success: true,
      message: "Booking cancelled successfully",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const deletedBooking = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid booking ID",
      });
    }
    const filter = buildBookingScopeFilter(req.user, {
      _id: new ObjectId(id),
    });

    const result = await bookingCollection.deleteOne(filter);
    if (result.deletedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Booking not found",
      });
    }
    res.status(200).send({
      success: true,
      message: "Booking deleted successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getBookingStats = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);

    const branchIdFilter =
      req.user.role === ROLES.ADMIN ? req.query.branchId : undefined;
    const filter = buildBookingScopeFilter(req.user, {
      ...(branchIdFilter && { branchId: branchIdFilter }),
    });

    const bookings = await bookingCollection.find(filter).toArray();

    let pendingBookings = 0;
    let confirmedBookings = 0;
    let inProgressBookings = 0;
    let completedBookings = 0;
    let cancelledBookings = 0;
    let totalRevenue = 0;

    for (const b of bookings) {
      const s = b.bookingStatus || b.status;
      if (s === BOOKING_STATUSES.PENDING_PAYMENT || s === "pending") {
        pendingBookings += 1;
      } else if (s === BOOKING_STATUSES.CONFIRMED) {
        confirmedBookings += 1;
      } else if (s === BOOKING_STATUSES.IN_PROGRESS) {
        inProgressBookings += 1;
      } else if (s === BOOKING_STATUSES.COMPLETED) {
        completedBookings += 1;
        totalRevenue += Number(b.price) || 0;
      } else if (s === BOOKING_STATUSES.CANCELLED) {
        cancelledBookings += 1;
      }
    }

    const totalBookings = bookings.length;
    const averageBookingValue =
      completedBookings > 0 ? totalRevenue / completedBookings : 0;

    res.status(200).send({
      success: true,
      message: "Booking statistics retrieved successfully",
      data: {
        totalBookings,
        pendingBookings,
        confirmedBookings,
        inProgressBookings,
        completedBookings,
        cancelledBookings,
        totalRevenue,
        averageBookingValue,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getServiceBookingStats = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const bookingCollection = getBookingCollection(db);
    const branchIdFilter =
      req.user.role === ROLES.ADMIN ? req.query.branchId : undefined;
    const filter = buildBookingScopeFilter(req.user, {
      ...(branchIdFilter && { branchId: branchIdFilter }),
    });

    const stats = await bookingCollection
      .aggregate([
        { $match: filter },
        {
          $group: {
            _id: "$serviceName",
            totalBookings: { $sum: 1 },
            totalRevenue: { $sum: "$price" },
          },
        },
      ])
      .toArray();

    res.status(200).send({
      success: true,
      message: "Service booking statistics retrieved successfully",
      data: stats,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createBooking,
  getAllBookings,
  getAllBookingById,
  updateBooking,
  updateBookingStatus,
  cancelBooking,
  deletedBooking,
  getBookingStats,
  getServiceBookingStats,
};

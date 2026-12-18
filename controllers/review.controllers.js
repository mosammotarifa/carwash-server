const { ObjectId } = require("mongodb");
const { getReviewCollection } = require("../models/review.models");
const {
  getBookingCollection,
  BOOKING_STATUSES,
} = require("../models/booking.models");
const { getBranchCollection } = require("../models/branch.models");
const { ROLES } = require("../utils/constants");

const recalculateBranchRating = async (db, branchId) => {
  if (!branchId || !ObjectId.isValid(branchId)) return null;

  const reviewCollection = getReviewCollection(db);
  const branchCollection = getBranchCollection(db);

  const visibleReviews = await reviewCollection
    .find({ branchId, isVisible: true })
    .toArray();

  const totalReviews = visibleReviews.length;
  const averageRating =
    totalReviews > 0
      ? Number(
          (
            visibleReviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) /
            totalReviews
          ).toFixed(2),
        )
      : 0;

  await branchCollection.updateOne(
    { _id: new ObjectId(branchId) },
    { $set: { averageRating, totalReviews, updatedAt: new Date() } },
  );

  return { averageRating, totalReviews };
};

const createReview = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const reviewCollection = getReviewCollection(db);
    const bookingCollection = getBookingCollection(db);

    const { bookingId, rating, comment } = req.body;

    const booking = await bookingCollection.findOne({
      _id: new ObjectId(bookingId),
    });
    if (!booking) {
      return res.status(404).send({
        success: false,
        message: "Booking not found",
      });
    }

    if (booking.userId !== req.user.userId) {
      return res.status(403).send({
        success: false,
        message: "You can only review your own bookings",
      });
    }

    const effectiveStatus = booking.bookingStatus || booking.status;
    if (effectiveStatus !== BOOKING_STATUSES.COMPLETED) {
      return res.status(400).send({
        success: false,
        message: "Only completed bookings can be reviewed",
      });
    }

    const existing = await reviewCollection.findOne({ bookingId });
    if (existing) {
      return res.status(409).send({
        success: false,
        message: "You have already reviewed this booking",
      });
    }

    const now = new Date();
    const reviewDoc = {
      bookingId,
      userId: req.user.userId,
      customerName: req.user.name || booking.customerName,
      branchId: booking.branchId || null,
      serviceId: booking.serviceId || null,
      serviceName: booking.serviceName || "",
      rating: Number(rating),
      comment: comment ? comment.trim() : "",
      isVisible: true,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const result = await reviewCollection.insertOne(reviewDoc);
      const ratingSummary = await recalculateBranchRating(db, booking.branchId);

      res.status(201).send({
        success: true,
        message: "Review submitted successfully",
        data: {
          _id: result.insertedId,
          ...reviewDoc,
          ...(ratingSummary && { branchRating: ratingSummary }),
        },
      });
    } catch (insertError) {
      if (insertError.code === 11000) {
        return res.status(409).send({
          success: false,
          message: "You have already reviewed this booking",
        });
      }
      throw insertError;
    }
  } catch (error) {
    next(error);
  }
};

const listReviewsByFilter = async (req, res, baseFilter) => {
  const db = req.app.locals.db;
  const reviewCollection = getReviewCollection(db);

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
  const skip = (page - 1) * limit;

  const allMatching = await reviewCollection
    .find(baseFilter)
    .sort({ createdAt: -1 })
    .toArray();

  const totalReviews = allMatching.length;
  const totalPages = Math.ceil(totalReviews / limit);
  const averageRating =
    totalReviews > 0
      ? Number(
          (
            allMatching.reduce((sum, r) => sum + Number(r.rating || 0), 0) /
            totalReviews
          ).toFixed(2),
        )
      : 0;

  return {
    currentPage: page,
    totalPages,
    totalReviews,
    averageRating,
    data: allMatching.slice(skip, skip + limit),
  };
};

const getBranchReviews = async (req, res, next) => {
  try {
    const { branchId } = req.params;
    if (!ObjectId.isValid(branchId)) {
      return res.status(400).send({
        success: false,
        message: "Invalid branch ID",
      });
    }

    const result = await listReviewsByFilter(req, res, {
      branchId,
      isVisible: true,
    });

    res.status(200).send({
      success: true,
      message: "Branch reviews retrieved successfully",
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

const getServiceReviews = async (req, res, next) => {
  try {
    const { serviceId } = req.params;
    if (!ObjectId.isValid(serviceId)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }

    const result = await listReviewsByFilter(req, res, {
      serviceId,
      isVisible: true,
    });

    res.status(200).send({
      success: true,
      message: "Service reviews retrieved successfully",
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

const getAllReviews = async (req, res, next) => {
  try {
    const { branchId, serviceId, isVisible, rating } = req.query;
    const filter = {
      ...(branchId && { branchId }),
      ...(serviceId && { serviceId }),
      ...(isVisible === "true" && { isVisible: true }),
      ...(isVisible === "false" && { isVisible: false }),
      ...(rating && { rating: Number(rating) }),
    };

    const result = await listReviewsByFilter(req, res, filter);
    res.status(200).send({
      success: true,
      message: "Reviews retrieved successfully",
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

const moderateReview = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const reviewCollection = getReviewCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid review ID",
      });
    }

    const updated = await reviewCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      {
        $set: {
          isVisible: req.body.isVisible,
          ...(req.body.moderationNote !== undefined && {
            moderationNote: req.body.moderationNote.trim(),
          }),
          moderatedBy: req.user.userId,
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" },
    );

    if (!updated) {
      return res.status(404).send({
        success: false,
        message: "Review not found",
      });
    }

    const ratingSummary = await recalculateBranchRating(db, updated.branchId);

    res.status(200).send({
      success: true,
      message: "Review visibility updated successfully",
      data: updated,
      ...(ratingSummary && { branchRating: ratingSummary }),
    });
  } catch (error) {
    next(error);
  }
};

const deleteReview = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const reviewCollection = getReviewCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid review ID",
      });
    }

    const filter =
      req.user.role === ROLES.ADMIN
        ? { _id: new ObjectId(id) }
        : { _id: new ObjectId(id), userId: req.user.userId };

    const existing = await reviewCollection.findOne(filter);
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Review not found",
      });
    }

    await reviewCollection.deleteOne({ _id: existing._id });
    await recalculateBranchRating(db, existing.branchId);

    res.status(200).send({
      success: true,
      message: "Review deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createReview,
  getBranchReviews,
  getServiceReviews,
  getAllReviews,
  moderateReview,
  deleteReview,
};

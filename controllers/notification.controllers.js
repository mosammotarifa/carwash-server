const { ObjectId } = require("mongodb");
const { getNotificationCollection } = require("../models/notification.models");

const getMyNotifications = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const notificationCollection = getNotificationCollection(db);

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const filter = {
      userId: req.user.userId,
      ...(req.query.unreadOnly === "true" && { isRead: false }),
    };

    const [totalNotifications, unreadCount, notifications] = await Promise.all([
      notificationCollection.countDocuments(filter),
      notificationCollection.countDocuments({
        userId: req.user.userId,
        isRead: false,
      }),
      notificationCollection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
    ]);

    res.status(200).send({
      success: true,
      message: "Notifications retrieved successfully",
      currentPage: page,
      totalPages: Math.ceil(totalNotifications / limit),
      totalNotifications,
      unreadCount,
      data: notifications,
    });
  } catch (error) {
    next(error);
  }
};

const markNotificationRead = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const notificationCollection = getNotificationCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid notification ID",
      });
    }

    const updated = await notificationCollection.findOneAndUpdate(
      { _id: new ObjectId(id), userId: req.user.userId },
      { $set: { isRead: true, readAt: new Date() } },
      { returnDocument: "after" },
    );

    if (!updated) {
      return res.status(404).send({
        success: false,
        message: "Notification not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Notification marked as read",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const markAllNotificationsRead = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const notificationCollection = getNotificationCollection(db);

    const result = await notificationCollection.updateMany(
      { userId: req.user.userId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } },
    );

    res.status(200).send({
      success: true,
      message: "All notifications marked as read",
      data: { modifiedCount: result.modifiedCount },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};

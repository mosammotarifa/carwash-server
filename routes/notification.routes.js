const express = require("express");
const {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} = require("../controllers/notification.controllers");
const { verifyToken } = require("../middlewares/auth.middleware");

const notificationRouter = express.Router();

notificationRouter.get("/my", verifyToken, getMyNotifications);
notificationRouter.patch("/read-all", verifyToken, markAllNotificationsRead);
notificationRouter.patch("/:id/read", verifyToken, markNotificationRead);

module.exports = { notificationRouter };

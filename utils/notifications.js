const { ObjectId } = require("mongodb");
const { getNotificationCollection } = require("../models/notification.models");
const { getUserCollection } = require("../models/user.models");

const NOTIFICATION_TYPES = Object.freeze({
  BOOKING_CONFIRMATION: "booking_confirmation",
  PAYMENT_SUCCESS: "payment_success",
  PAYMENT_FAILURE: "payment_failure",
  BOOKING_CANCELLATION: "booking_cancellation",
  BOOKING_COMPLETION: "booking_completion",
});

const buildNotificationCopy = (type, context = {}) => {
  const serviceName = context.serviceName || "Car Wash Service";
  const branchName = context.branchName || "our branch";
  const dateSlot =
    context.bookingDate && context.bookingTime
      ? `${context.bookingDate} at ${context.bookingTime}`
      : "your scheduled slot";

  switch (type) {
    case NOTIFICATION_TYPES.BOOKING_CONFIRMATION:
      return {
        title: "Booking Confirmed",
        message: `Your booking for ${serviceName} at ${branchName} on ${dateSlot} has been confirmed.`,
      };
    case NOTIFICATION_TYPES.PAYMENT_SUCCESS:
      return {
        title: "Payment Successful",
        message: `We received your payment of ${context.amount ?? ""} for ${serviceName}.`,
      };
    case NOTIFICATION_TYPES.PAYMENT_FAILURE:
      return {
        title: "Payment Failed",
        message: `Your payment attempt for ${serviceName} did not succeed. Please retry checkout.`,
      };
    case NOTIFICATION_TYPES.BOOKING_CANCELLATION:
      return {
        title: "Booking Cancelled",
        message: `Your booking for ${serviceName} on ${dateSlot} has been cancelled.`,
      };
    case NOTIFICATION_TYPES.BOOKING_COMPLETION:
      return {
        title: "Booking Completed",
        message: `Your ${serviceName} at ${branchName} is complete. Thank you for choosing us!`,
      };
    default:
      return {
        title: "Booking Update",
        message: `There is an update on your booking for ${serviceName}.`,
      };
  }
};

/**
 * Persists an in-app notification record and attempts email delivery when a
 * mailer transport (e.g. app.locals.mailer) is configured.
 */
const dispatchNotification = async ({ app, db, userId, type, context = {} }) => {
  if (!db || !userId) return null;

  const notificationCollection = getNotificationCollection(db);
  const userCollection = getUserCollection(db);

  let recipientEmail = context.email || null;
  if (!recipientEmail && ObjectId.isValid(userId)) {
    const user = await userCollection.findOne(
      { _id: new ObjectId(userId) },
      { projection: { email: 1 } },
    );
    recipientEmail = user?.email || null;
  }

  const { title, message } = buildNotificationCopy(type, context);

  let emailStatus = "skipped";
  const mailer = app?.locals?.mailer;
  if (mailer && typeof mailer.sendMail === "function" && recipientEmail) {
    try {
      await mailer.sendMail({
        from: process.env.EMAIL_FROM || "noreply@carwash.local",
        to: recipientEmail,
        subject: title,
        text: message,
      });
      emailStatus = "sent";
    } catch (err) {
      emailStatus = "failed";
    }
  }

  const doc = {
    userId,
    recipientEmail,
    type,
    title,
    message,
    bookingId: context.bookingId || null,
    paymentId: context.paymentId || null,
    emailStatus,
    isRead: false,
    createdAt: new Date(),
  };

  const result = await notificationCollection.insertOne(doc);
  return { _id: result.insertedId, ...doc };
};

module.exports = {
  NOTIFICATION_TYPES,
  dispatchNotification,
};

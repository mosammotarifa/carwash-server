const { BOOKING_STATUSES, PAYMENT_STATUSES } = require("../utils/constants");

const getBookingCollection = (db) => {
  return db.collection("booking");
};

module.exports = {
  getBookingCollection,
  BOOKING_STATUSES,
  PAYMENT_STATUSES,
};

const { PAYMENT_STATUSES } = require("../utils/constants");

const getPaymentCollection = (db) => {
  return db.collection("payments");
};

module.exports = { getPaymentCollection, PAYMENT_STATUSES };

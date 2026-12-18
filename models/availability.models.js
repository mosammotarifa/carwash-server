const getAvailabilityCollection = (db) => {
  return db.collection("branchAvailability");
};

module.exports = { getAvailabilityCollection };

const getVehicleCollection = (db) => {
  return db.collection("vehicles");
};

module.exports = { getVehicleCollection };

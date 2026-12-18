const getNotificationCollection = (db) => {
  return db.collection("notifications");
};

module.exports = { getNotificationCollection };

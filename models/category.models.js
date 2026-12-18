const getCategoryCollection = (db) => {
  return db.collection("categories");
};

module.exports = { getCategoryCollection };

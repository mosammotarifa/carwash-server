const getBranchCollection = (db) => {
  return db.collection("branches");
};

module.exports = { getBranchCollection };

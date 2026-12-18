const getBranchServiceCollection = (db) => {
  return db.collection("branchServices");
};

module.exports = { getBranchServiceCollection };

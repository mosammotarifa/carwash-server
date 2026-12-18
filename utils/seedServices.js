const { getServiceCollection } = require("../models/service.models");
const servicesData = require("../data/services.json");

/**
 * Seeds default global services when no global services exist so branches
 * always have a global catalog to select from while also supporting custom services.
 */
const seedServices = async (db) => {
  try {
    const serviceCollection = getServiceCollection(db);
    const existingGlobalCount = await serviceCollection.countDocuments({
      $or: [
        { isGlobal: true },
        { branchId: null },
        { branchId: { $exists: false } },
      ],
    });

    if (existingGlobalCount > 0) {
      console.log("Global services already exist. Skipping seeding");
      return;
    }

    const now = new Date();
    const docs = servicesData.map((s) => ({
      ...s,
      isGlobal: true,
      branchId: null,
      createdAt: now,
      updatedAt: now,
    }));

    await serviceCollection.insertMany(docs);
    console.log("Initial global services inserted successfully!");
  } catch (error) {
    console.log("Services Seeding Failed", error);
    throw error;
  }
};

module.exports = { seedServices };

const { getCategoryCollection } = require("../models/category.models");

const DEFAULT_CATEGORIES = [
  {
    name: "Exterior",
    slug: "exterior",
    description: "Exterior hand wash, foam wash, waxing, and tire care.",
  },
  {
    name: "Interior",
    slug: "interior",
    description: "Interior vacuuming, upholstery, dashboard, and AC vent cleaning.",
  },
  {
    name: "Premium",
    slug: "premium",
    description: "Complete interior and exterior car wash packages.",
  },
  {
    name: "Detailing",
    slug: "detailing",
    description: "Paint correction, polishing, and ceramic coating.",
  },
  {
    name: "Special",
    slug: "special",
    description: "Engine bay cleaning and specialized treatments.",
  },
  {
    name: "General",
    slug: "general",
    description: "General car wash and maintenance services.",
  },
];

const seedCategories = async (db) => {
  try {
    const categoryCollection = getCategoryCollection(db);
    const existing = await categoryCollection.countDocuments();
    if (existing > 0) {
      return;
    }

    const now = new Date();
    const docs = DEFAULT_CATEGORIES.map((cat) => ({
      ...cat,
      image: "",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    }));

    await categoryCollection.insertMany(docs);
    console.log("Default service categories inserted successfully!");
  } catch (error) {
    console.error("Category seeding failed", error);
    throw error;
  }
};

module.exports = { seedCategories, DEFAULT_CATEGORIES };

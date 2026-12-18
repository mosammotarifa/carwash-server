const http = require("node:http");
const { PassThrough } = require("node:stream");
const { ObjectId } = require("mongodb");

const haversineMeters = ([lng1, lat1], [lng2, lat2]) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

class InMemoryCollection {
  constructor(initialDocs = []) {
    this.docs = initialDocs.map((d) => ({ ...d }));
  }

  _matches(doc, filter = {}) {
    return Object.entries(filter).every(([key, value]) => {
      if (key === "$or") {
        return value.some((sub) => this._matches(doc, sub));
      }
      if (
        value &&
        typeof value === "object" &&
        !(value instanceof ObjectId) &&
        !(value instanceof Date)
      ) {
        if ("$in" in value) {
          return value.$in.some((item) =>
            item instanceof ObjectId && doc[key] instanceof ObjectId
              ? item.equals(doc[key])
              : item === doc[key],
          );
        }
        if ("$ne" in value) {
          return value.$ne instanceof ObjectId && doc[key] instanceof ObjectId
            ? !value.$ne.equals(doc[key])
            : doc[key] !== value.$ne;
        }
        if ("$regex" in value) {
          const flags = value.$options || "";
          const regex = new RegExp(value.$regex, flags);
          return regex.test(String(doc[key] ?? ""));
        }
        if ("$gte" in value || "$lt" in value) {
          const target = doc[key];
          if ("$gte" in value && !(target >= value.$gte)) return false;
          if ("$lt" in value && !(target < value.$lt)) return false;
          return true;
        }
        return false;
      }
      if (value instanceof ObjectId && doc[key] instanceof ObjectId) {
        return doc[key].equals(value);
      }
      return doc[key] === value;
    });
  }

  _project(doc, projection) {
    if (!doc) return null;
    const clone = { ...doc };
    if (projection && projection.password === 0) {
      delete clone.password;
    }
    return clone;
  }

  async findOne(filter, options = {}) {
    const found = this.docs.find((doc) => this._matches(doc, filter));
    return this._project(found, options.projection);
  }

  async insertOne(doc) {
    const insertedId = doc._id || new ObjectId();
    this.docs.push({ ...doc, _id: insertedId });
    return { acknowledged: true, insertedId };
  }

  async updateOne(filter, update) {
    const idx = this.docs.findIndex((doc) => this._matches(doc, filter));
    if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
    if (update.$set) {
      this.docs[idx] = { ...this.docs[idx], ...update.$set };
    }
    return { matchedCount: 1, modifiedCount: 1 };
  }

  async updateMany(filter, update) {
    let matchedCount = 0;
    this.docs = this.docs.map((doc) => {
      if (this._matches(doc, filter)) {
        matchedCount += 1;
        return update.$set ? { ...doc, ...update.$set } : doc;
      }
      return doc;
    });
    return { matchedCount, modifiedCount: matchedCount };
  }

  async findOneAndUpdate(filter, update, options = {}) {
    const idx = this.docs.findIndex((doc) => this._matches(doc, filter));
    if (idx === -1) return null;
    if (update.$set) {
      this.docs[idx] = { ...this.docs[idx], ...update.$set };
    }
    return this._project(this.docs[idx], options.projection);
  }

  async deleteOne(filter) {
    const idx = this.docs.findIndex((doc) => this._matches(doc, filter));
    if (idx === -1) return { deletedCount: 0 };
    this.docs.splice(idx, 1);
    return { deletedCount: 1 };
  }

  async deleteMany(filter) {
    const before = this.docs.length;
    this.docs = this.docs.filter((doc) => !this._matches(doc, filter));
    return { deletedCount: before - this.docs.length };
  }

  async countDocuments(filter = {}) {
    return this.docs.filter((doc) => this._matches(doc, filter)).length;
  }

  find(filter = {}, options = {}) {
    let results = this.docs
      .filter((doc) => this._matches(doc, filter))
      .map((doc) => this._project(doc, options.projection));
    let skipCount = 0;
    let limitCount = results.length;

    const cursor = {
      sort(sortSpec) {
        const [[field, dir]] = Object.entries(sortSpec);
        results = [...results].sort((a, b) => {
          if (a[field] < b[field]) return -1 * dir;
          if (a[field] > b[field]) return 1 * dir;
          return 0;
        });
        return cursor;
      },
      skip(n) {
        skipCount = n;
        return cursor;
      },
      limit(n) {
        limitCount = n;
        return cursor;
      },
      async toArray() {
        return results.slice(skipCount, skipCount + limitCount);
      },
    };
    return cursor;
  }

  aggregate(pipeline = []) {
    let results = [...this.docs];
    for (const stage of pipeline) {
      if (stage.$geoNear) {
        const {
          near,
          distanceField = "distance",
          maxDistance = Infinity,
          query = {},
        } = stage.$geoNear;
        results = results
          .filter((doc) => this._matches(doc, query) && doc.location?.coordinates)
          .map((doc) => ({
            ...doc,
            [distanceField]: haversineMeters(
              near.coordinates,
              doc.location.coordinates,
            ),
          }))
          .filter((doc) => doc[distanceField] <= maxDistance)
          .sort((a, b) => a[distanceField] - b[distanceField]);
      } else if (stage.$match !== undefined) {
        results = results.filter((doc) => this._matches(doc, stage.$match));
      } else if (stage.$group !== undefined) {
        const groupSpec = stage.$group;
        const idField =
          typeof groupSpec._id === "string" && groupSpec._id.startsWith("$")
            ? groupSpec._id.slice(1)
            : null;
        const groups = new Map();
        for (const doc of results) {
          const groupKey = idField ? doc[idField] : groupSpec._id;
          if (!groups.has(groupKey)) {
            const entry = { _id: groupKey };
            for (const [accKey, expr] of Object.entries(groupSpec)) {
              if (accKey !== "_id") entry[accKey] = 0;
            }
            groups.set(groupKey, entry);
          }
          const acc = groups.get(groupKey);
          for (const [accKey, expr] of Object.entries(groupSpec)) {
            if (accKey === "_id") continue;
            if (expr && "$sum" in expr) {
              if (typeof expr.$sum === "number") {
                acc[accKey] += expr.$sum;
              } else if (
                typeof expr.$sum === "string" &&
                expr.$sum.startsWith("$")
              ) {
                acc[accKey] += Number(doc[expr.$sum.slice(1)]) || 0;
              }
            }
          }
        }
        results = Array.from(groups.values());
      } else if (stage.$limit !== undefined) {
        results = results.slice(0, stage.$limit);
      }
    }
    return {
      async toArray() {
        return results;
      },
    };
  }
}

const createInMemoryDb = (initialCollections = {}) => {
  const collections = { ...initialCollections };
  return {
    collection(name) {
      if (!collections[name]) {
        collections[name] = new InMemoryCollection();
      }
      return collections[name];
    },
  };
};

const requestJson = (
  app,
  path,
  { method = "GET", token, body, rawBody, headers = {} } = {},
) =>
  new Promise((resolve, reject) => {
    const socket = new PassThrough();
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = path;
    req.headers = {
      host: "localhost",
      ...headers,
      ...(token && { authorization: `Bearer ${token}` }),
    };

    if (rawBody !== undefined) {
      const payload = Buffer.isBuffer(rawBody)
        ? rawBody
        : Buffer.from(rawBody);
      req.headers["content-type"] =
        req.headers["content-type"] || "application/json";
      req.headers["content-length"] = String(payload.length);
      req.push(payload);
    } else if (body !== undefined) {
      const payload = Buffer.from(JSON.stringify(body));
      req.headers["content-type"] = "application/json";
      req.headers["content-length"] = String(payload.length);
      req.push(payload);
    }
    req.push(null);

    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    res.assignSocket(new PassThrough());

    res.write = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      return origWrite(chunk, encoding, cb);
    };

    res.end = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      let data = raw;
      try {
        data = JSON.parse(raw);
      } catch {
        // leave raw string
      }
      origEnd(chunk, encoding, cb);
      resolve({ status: res.statusCode, data });
    };

    res.on("error", reject);
    app(req, res);
  });

module.exports = { InMemoryCollection, createInMemoryDb, requestJson };

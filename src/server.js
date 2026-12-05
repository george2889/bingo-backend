import cors from "cors";
import express from "express";
import helmet from "helmet";
import multer from "multer";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabase, isUniqueViolation } from "./db.js";
import { createToken, hashPassword, verifyPassword } from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const port = Number(process.env.PORT || 3001);
const corsOrigin = process.env.CORS_ORIGIN ||
  "http://localhost:5173,http://localhost:8443,https://bingotesting238.netlify.app";
const teachableMachineModelUrl = process.env.TEACHABLE_MACHINE_MODEL_URL ||
  "https://teachablemachine.withgoogle.com/models/BtkIYoKqp/";
mkdirSync(path.resolve(rootDir, "uploads"), { recursive: true });

const db = await createDatabase(process.env.DATABASE_URL);
const sortingData = JSON.parse(
  await readFile(path.resolve(rootDir, "src/data/sortingData.json"), "utf8"),
);

const modelLabelExamples = new Map([
  ["Aerosol Can", "Aerosol can"],
  ["Aluminum Can", "Aluminum can"],
  ["Aluminum Foil Clean", "Clean aluminum foil"],
  ["Aluminum Foil with food residue", "Aluminum foil with food residue"],
  ["Background (nothing in frame)", null],
  ["Bamboo fork, knife, or spoon (untreated/coated)", "Bamboo fork, knife or spoon (untreated and uncoated)"],
  ["Bread and pasta", "Bread and pasta"],
  ["Broken ceramic mug", "Broken ceramic mug"],
  ["Broken mirror", "Broken mirror"],
  ["Bubble wrap", "Bubble wrap"],
  ["Candy Wrapper", "Candy wrapper"],
  ["Cardboard shipping box", "Cardboard shipping box"],
  ["Cell phone", "Cell phone"],
  ["Cereal box", "Cereal box"],
  ["CFL light bulb", "CFL light bulb"],
  ["Chip bag", "Chip bag"],
  ["Coffee pod", "Coffee pod"],
  ["Cooking oil (large amount)", "Cooking oil (large amount)"],
  ["Disposable diaper", "Disposable diaper"],
  ["Egg shells", "Egg shells"],
  ["Empty metal paint can", "Empty metal paint can"],
  ["Flexible plastic squeeze pouch", "Flexible plastic squeeze pouch (e.g., GoGo squeeZ)"],
  ["Foam packing peanuts", "Foam packing peanuts"],
  ["Foam takeout box", "Foam takeout box"],
  ["Glass beverage bottle", "Glass beverage bottle"],
  ["Glass jam jar", "Glass jam jar"],
  ["Greasy uncoated pizza box", "Greasy uncoated pizza box"],
  ["Hardcover book", "Hardcover book"],
  ["Household battery", "Household battery"],
  ["Large tree stump", "Large tree stump"],
  ["Lawn clippings", "Lawn clippings"],
  ["Leaves", "Leaves"],
  ["Leftover paint", "Leftover paint"],
  ["Metal pot/pan", "Metal pot/pan"],
  ["Newspaper", "Newspaper"],
  ["Old laptop", "Old laptop"],
  ["Old medication", "Old medication"],
  ["Palm frond", "Palm fronds"],
  ["Paper coffee cup", "Paper coffee cup"],
  ["Paper egg carton (clean)", "Paper egg carton (clean)"],
  ["Paper napkin", "Paper napkin"],
  ["Paper receipt", "Paper receipt"],
  ["Paperback book", "Paperback book"],
  ["PET berry clamshell", "PET berry clamshell"],
  ["Pizza box with shiny plastic coating", "Pizza box with shiny plastic coating"],
  ["Plastic bucket", "Plastic bucket"],
  ["Plastic clothes hanger", "Plastic clothes hanger"],
  ["Plastic detergent bottle", "Plastic detergent bottle"],
  ["Plastic food container", "Plastic food container"],
  ["Plastic laundry basket", "Plastic laundry basket"],
  ["Plastic milk jug", "Plastic milk jug"],
  ["Plastic prescription bottle", "Plastic prescription bottle"],
  ["Plastic pump top", "Plastic pump top (from soap or lotion bottle)"],
  ["Plastic shampoo bottle", "Plastic shampoo bottle"],
  ["Plastic shopping bag", "Plastic shopping bag"],
  ["Plastic storage box", "Plastic storage box"],
  ["Plastic water bottle", "Plastic water bottle"],
  ["Poison oak", "Poison oak"],
  ["Shelf-stable juice carton", "Shelf-stable juice carton"],
  ["Shredded paper", "Shredded paper"],
  ["Small amount of cooking oil left in pan", "Small amount of cooking oil left in a pan"],
  ["Small solid plastic toy", "Small solid plastic toy"],
  ["Tin food can", "Tin food can"],
  ["Uncoated paper plate", "Uncoated paper plate"],
  ["Used medical needle", "Used medical needle"],
  ["Used motor oil", "Used motor oil"],
]);

const app = express();
app.use(helmet());
app.use(cors({
  origin: corsOrigin === "*" ? true : corsOrigin.split(",").map((value) => value.trim()),
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));

const upload = multer({
  dest: path.resolve(rootDir, "uploads"),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter(_req, file, callback) {
    if (file.mimetype.startsWith("image/")) {
      callback(null, true);
    } else {
      callback(new Error("Only image uploads are allowed"), false);
    }
  },
});

function locationForCity(city) {
  const cityName = String(city || "").split(",")[0].trim().toLowerCase();
  return sortingData.locations.find((location) =>
    location.city_or_county.split(" (")[0].trim().toLowerCase() === cityName,
  );
}

function publicUser(row) {
  return {
    id: row.id,
    firstName: row.first_name,
    username: row.username,
    email: row.email,
    city: row.city,
    homeType: row.home_type,
  };
}

async function authUser(req, res, next) {
  const authorization = req.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return res.status(401).json({ error: "Authentication required" });

  req.user = await db.one(
    "SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token = $1",
    [token],
  );
  if (!req.user) return res.status(401).json({ error: "Invalid or expired session" });
  next();
}

function validatePassword(password) {
  return typeof password === "string" && password.length >= 8 && /\d/.test(password);
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "loop-backend" });
});

app.get("/api/locations", (_req, res) => {
  const locations = sortingData.locations.map((location) => ({
    ...location,
    city: `${location.city_or_county.split(" (")[0].trim()}, California`,
  }));
  res.json({ locations });
});

app.get("/api/items", (req, res) => {
  const search = String(req.query.search || "").trim().toLowerCase();
  const items = sortingData.items
    .filter((item) => !search ||
      `${item.example} ${item.material} ${item.item_class}`.toLowerCase().includes(search))
    .slice()
    .sort((a, b) => a.example.localeCompare(b.example));
  res.json({ items });
});

app.get("/api/scanner/config", (_req, res) => {
  res.json({
    modelUrl: teachableMachineModelUrl.endsWith("/")
      ? teachableMachineModelUrl
      : `${teachableMachineModelUrl}/`,
    classLabels: Array.from(modelLabelExamples.keys()),
  });
});

app.post("/api/lookup", (req, res) => {
  const itemClass = String(req.body.itemClass || req.body.item_class || "").trim();
  const city = String(req.body.city || "");
  const homeType = String(req.body.homeType || req.body.home_type || "");
  const location = locationForCity(city);

  if (!location) return res.status(404).json({ error: "Unknown location" });
  if (location.location_id === "berkeley_ca" && !homeType) {
    return res.json({ location, rule: null, requiresHomeType: true });
  }

  const rule = sortingData.rules.find((entry) =>
    entry.ruleset_id === location.ruleset_id && entry.item_class === itemClass,
  );
  if (!rule) return res.status(404).json({ error: "No sorting rule found" });

  res.json({
    location,
    rule,
    binLabel: getBinLabel(rule.bin),
    binSummary: getBinSummary(rule.bin),
  });
});

app.post("/api/auth/register", async (req, res) => {
  const firstName = String(req.body.firstName || req.body.first_name || "").trim();
  const username = String(req.body.username || "").trim();
  const email = String(req.body.email || "").trim();
  const password = String(req.body.password || "");
  const city = String(req.body.city || "Lafayette, California").trim();
  const homeType = String(req.body.homeType || req.body.home_type || "").trim();

  if (!firstName || !username || !email || !validatePassword(password)) {
    return res.status(400).json({ error: "Name, username, email, and a valid password are required" });
  }
  if (!locationForCity(city)) return res.status(400).json({ error: "Unknown location" });

  const { salt, hash } = hashPassword(password);
  try {
    const user = await db.one(`
      INSERT INTO users (first_name, username, email, password_hash, password_salt, city, home_type)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `, [firstName, username, email, hash, salt, city, homeType]);
    const token = createToken();
    await db.query("INSERT INTO sessions (token, user_id) VALUES ($1, $2)", [token, user.id]);
    res.status(201).json({ token, user: publicUser(user) });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return res.status(409).json({ error: "Username or email is already in use" });
    }
    throw error;
  }
});

app.post("/api/auth/login", async (req, res) => {
  const id = String(req.body.id || req.body.identifier || "").trim();
  const password = String(req.body.password || "");
  if (!id || !password) return res.status(400).json({ error: "Identifier and password are required" });

  const user = await db.one(
    "SELECT * FROM users WHERE lower(username) = lower($1) OR lower(email) = lower($1) LIMIT 1",
    [id],
  );
  if (!user || !verifyPassword(password, user.password_salt, user.password_hash)) {
    return res.status(401).json({ error: "Email, username, or password is incorrect" });
  }

  const token = createToken();
  await db.query("INSERT INTO sessions (token, user_id) VALUES ($1, $2)", [token, user.id]);
  res.json({ token, user: publicUser(user) });
});

app.post("/api/auth/logout", authUser, async (req, res) => {
  const authorization = req.get("authorization") || "";
  const token = authorization.slice(7);
  await db.query("DELETE FROM sessions WHERE token = $1", [token]);
  res.status(204).end();
});

app.get("/api/auth/me", authUser, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.patch("/api/profile", authUser, async (req, res) => {
  const firstName = String(req.body.firstName || req.body.first_name || req.user.first_name).trim();
  const username = String(req.body.username || req.user.username).trim();
  const email = String(req.body.email || req.user.email).trim();
  const city = String(req.body.city || req.user.city).trim();
  const homeType = String(
    req.body.homeType || req.body.home_type || req.user.home_type,
  ).trim();

  if (!firstName || !username || !email) {
    return res.status(400).json({ error: "Name, username, and email are required" });
  }
  if (!locationForCity(city)) return res.status(400).json({ error: "Unknown location" });

  const newPassword = req.body.password;
  if (newPassword !== undefined && newPassword !== "" && !validatePassword(newPassword)) {
    return res.status(400).json({ error: "Use at least 8 characters and include a number" });
  }
  const { salt, hash } = newPassword
    ? hashPassword(newPassword)
    : { salt: req.user.password_salt, hash: req.user.password_hash };

  let user;
  try {
    user = await db.one(`
      UPDATE users
      SET first_name = $1, username = $2, email = $3, city = $4, home_type = $5,
          password_hash = $6, password_salt = $7, updated_at = now()
      WHERE id = $8
      RETURNING *
    `, [firstName, username, email, city, homeType, hash, salt, req.user.id]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return res.status(409).json({ error: "Username or email is already in use" });
    }
    throw error;
  }

  res.json({ user: publicUser(user) });
});

app.post("/api/scans", upload.single("photo"), (req, res) => {
  const city = String(req.body.city || req.query.city || "Lafayette, California");
  const homeType = String(req.body.homeType || req.body.home_type || "");
  const prediction = req.body.prediction && typeof req.body.prediction === "object"
    ? req.body.prediction
    : null;
  const className = String(
    req.body.className || prediction?.className || req.body.prediction || "",
  ).trim();
  const rawProbability = req.body.probability ?? prediction?.probability;
  const probability = rawProbability === undefined ? null : Number(rawProbability);
  if (!className) {
    return res.status(400).json({ error: "A model prediction className is required" });
  }
  if (rawProbability !== undefined &&
      (!Number.isFinite(probability) || probability < 0 || probability > 1)) {
    return res.status(400).json({ error: "Prediction probability must be between 0 and 1" });
  }

  if (!modelLabelExamples.has(className)) {
    return res.status(422).json({ error: "The model prediction is not a supported class" });
  }
  const itemExample = modelLabelExamples.get(className);
  if (!itemExample) {
    return res.status(422).json({ error: "No sortable item was recognized in the image" });
  }

  const location = locationForCity(city);
  if (!location) return res.status(404).json({ error: "Unknown location" });
  if (location.location_id === "berkeley_ca" && !homeType) {
    return res.json({ location, item: null, rule: null, requiresHomeType: true });
  }

  const item = sortingData.items.find((entry) => entry.example === itemExample);
  const rule = sortingData.rules.find((entry) =>
    entry.ruleset_id === location.ruleset_id && entry.item_class === item.item_class,
  );

  res.status(201).json({
    item,
    prediction: { className, probability },
    location,
    rule,
    binLabel: rule ? getBinLabel(rule.bin) : null,
    binSummary: rule ? getBinSummary(rule.bin) : null,
    photo: req.file ? {
      filename: req.file.filename,
      mimetype: req.file.mimetype,
      size: req.file.size,
    } : null,
  });
});

function getBinLabel(bin) {
  return ({
    recycling: "Recycling",
    trash: "Landfill",
    compost: "Compost / organics",
    special_disposal: "Special disposal",
    needs_verification: "Needs local verification",
  })[bin] || "Check local rules";
}

function getBinSummary(bin) {
  return ({
    recycling: "Place in your recycling cart.",
    trash: "Place in your landfill cart.",
    compost: "Place in your organics cart.",
    special_disposal: "Use an approved special collection or drop-off.",
    needs_verification: "The available local guidance does not confirm this item’s cart destination. Check the linked local guide before sorting.",
  })[bin] || "Check your local guide before sorting.";
}

app.use((error, _req, res, _next) => {
  console.error(error);
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ error: error.message });
  }
  res.status(500).json({ error: error.message || "Internal server error" });
});

export { app, db };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  app.listen(port, "0.0.0.0", () => {
    console.log(`Loop backend listening on http://localhost:${port}`);
  });
}

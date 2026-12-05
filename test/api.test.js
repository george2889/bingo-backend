import test from "node:test";
import assert from "node:assert/strict";
import { app, db } from "../src/server.js";

test("health endpoint is available", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  const response = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
  await new Promise((resolve) => server.close(resolve));
});

test("CORS allows local development and the Netlify frontend", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;

  for (const origin of [
    "http://localhost:5173",
    "https://bingotesting238.netlify.app",
  ]) {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { origin },
    });
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
  }
  await new Promise((resolve) => server.close(resolve));
});

test("locations and lookup work", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;

  const locations = await fetch(`http://127.0.0.1:${port}/api/locations`);
  assert.equal(locations.status, 200);
  assert.ok((await locations.json()).locations.length >= 6);

  const lookup = await fetch(`http://127.0.0.1:${port}/api/lookup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ itemClass: "plastic bottle", city: "Lafayette, California" }),
  });
  assert.equal(lookup.status, 200);
  assert.equal((await lookup.json()).rule.bin, "recycling");
  await new Promise((resolve) => server.close(resolve));
});

test("scanner resolves Teachable Machine predictions to local sorting rules", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;

  const config = await fetch(`http://127.0.0.1:${port}/api/scanner/config`);
  assert.equal(config.status, 200);
  const scannerConfig = await config.json();
  assert.equal(scannerConfig.modelUrl, "https://teachablemachine.withgoogle.com/models/BtkIYoKqp/");
  assert.equal(scannerConfig.classLabels.length, 66);
  assert.ok(scannerConfig.classLabels.includes("Background (nothing in frame)"));

  for (const className of scannerConfig.classLabels.filter(
    (label) => label !== "Background (nothing in frame)",
  )) {
    const mappedScan = await fetch(`http://127.0.0.1:${port}/api/scans`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ className, city: "Lafayette, California" }),
    });
    assert.equal(mappedScan.status, 201, `${className} should map to a catalog item and rule`);
    const mappedResult = await mappedScan.json();
    assert.ok(mappedResult.item, `${className} should return its catalog item`);
    assert.ok(mappedResult.rule, `${className} should return a local sorting rule`);
  }

  const scan = await fetch(`http://127.0.0.1:${port}/api/scans`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      className: "Bread and pasta",
      probability: 0.94,
      city: "Lafayette, California",
    }),
  });
  assert.equal(scan.status, 201);
  const result = await scan.json();
  assert.equal(result.item.example, "Bread and pasta");
  assert.equal(result.prediction.probability, 0.94);
  assert.equal(result.rule.bin, "compost");
  await new Promise((resolve) => server.close(resolve));
});

test("scanner rejects unsupported model classes instead of guessing an item", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  const response = await fetch(`http://127.0.0.1:${port}/api/scans`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ className: "unknown", city: "Lafayette, California" }),
  });
  assert.equal(response.status, 422);
  await new Promise((resolve) => server.close(resolve));
});

test("scanner does not assign a sorting rule to the model background class", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  const response = await fetch(`http://127.0.0.1:${port}/api/scans`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      className: "Background (nothing in frame)",
      city: "Lafayette, California",
    }),
  });
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error, "No sortable item was recognized in the image");
  await new Promise((resolve) => server.close(resolve));
});

test("registration, profile, and logout work", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  const suffix = `${Date.now()}${Math.random()}`;

  const register = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      firstName: "Test",
      username: `tester${suffix}`,
      email: `tester${suffix}@example.com`,
      password: "password123",
      city: "Lafayette, California",
    }),
  });
  assert.equal(register.status, 201);
  const auth = await register.json();

  const me = await fetch(`http://127.0.0.1:${port}/api/auth/me`, {
    headers: { authorization: `Bearer ${auth.token}` },
  });
  assert.equal(me.status, 200);

  const profile = await fetch(`http://127.0.0.1:${port}/api/profile`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({ city: "Berkeley, California", homeType: "duplex", password: "newpassword456" }),
  });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).user.city, "Berkeley, California");

  const relogin = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: `tester${suffix}`, password: "newpassword456" }),
  });
  assert.equal(relogin.status, 200);

  const logout = await fetch(`http://127.0.0.1:${port}/api/auth/logout`, {
    method: "POST",
    headers: { authorization: `Bearer ${auth.token}` },
  });
  assert.equal(logout.status, 204);
  await new Promise((resolve) => server.close(resolve));
});

test("usernames and emails are unique case-insensitively and login ignores case", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  const suffix = `${Date.now()}`;
  const body = {
    firstName: "Case",
    username: `CaseUser${suffix}`,
    email: `Case${suffix}@Example.com`,
    password: "password123",
    city: "Lafayette, California",
  };
  const post = (url, payload) => fetch(`http://127.0.0.1:${port}${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

  assert.equal((await post("/api/auth/register", body)).status, 201);
  const duplicate = await post("/api/auth/register", {
    ...body,
    username: body.username.toLowerCase(),
    email: `other${suffix}@example.com`,
  });
  assert.equal(duplicate.status, 409);

  const login = await post("/api/auth/login", { id: body.email.toUpperCase(), password: "password123" });
  assert.equal(login.status, 200);
  await new Promise((resolve) => server.close(resolve));
});

test.after(() => db.close());

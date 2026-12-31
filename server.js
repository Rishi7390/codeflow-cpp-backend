
const express = require("express");
const cors = require("cors");

const app = express();

const PORT = process.env.PORT || 10000;

const JUDGE0_URL = (
  process.env.JUDGE0_API_URL || "https://ce.judge0.com"
).replace(/\/+$/, "");

const LANGUAGE_ID = 54;

// ==========================================
// MIDDLEWARE
// ==========================================

app.use(cors({
  origin: process.env.ALLOWED_ORIGIN || "*",
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type"]
}));

app.use(express.json({ limit: "100kb" }));

// ==========================================
// JUDGE0 HEADERS
// ==========================================

function judgeHeaders() {
  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json"
  };

  if (process.env.JUDGE0_AUTH_TOKEN) {
    headers["X-Auth-Token"] =
      process.env.JUDGE0_AUTH_TOKEN;
  }

  return headers;
}

// ==========================================
// SAFE JUDGE0 REQUEST
// ==========================================

async function judgeRequest(url, options = {}) {
  let response;

  try {
    response = await fetch(url, {
      ...options,
      headers: {
        ...judgeHeaders(),
        ...(options.headers || {})
      },
      signal: AbortSignal.timeout(20000)
    });
  } catch (error) {
    throw new Error(
      "Could not connect to Judge0: " +
      error.message
    );
  }

  const raw = await response.text();

  const contentType =
    response.headers.get("content-type") || "";

  // Never blindly parse HTML as JSON.
  if (
    !contentType.toLowerCase().includes("json") ||
    !raw.trim().startsWith("{")
  ) {
    throw new Error(
      "Judge0 returned a non-JSON response.\n" +
      "HTTP Status: " + response.status + "\n" +
      "Content-Type: " + contentType + "\n" +
      "Response URL: " + response.url + "\n" +
      "Response Preview: " + raw.slice(0, 700)
    );
  }

  let data;

  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(
      "Judge0 returned invalid JSON. HTTP " +
      response.status
    );
  }

  if (!response.ok) {
    throw new Error(
      "Judge0 API Error: HTTP " +
      response.status + "\n" +
      JSON.stringify(data)
    );
  }

  return data;
}

// ==========================================
// HOME ROUTE
// ==========================================

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "CodeFlow C++ Backend is running!",
    language: "C++17",
    compiler: "Judge0",
    version: "2.0.0"
  });
});

// ==========================================
// BACKEND HEALTH
// ==========================================

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    backend: "working",
    message: "CodeFlow backend is online."
  });
});

// ==========================================
// JUDGE0 COMPILER HEALTH
// ==========================================

app.get("/api/compiler-health", async (req, res) => {
  try {
    const data = await judgeRequest(
      JUDGE0_URL + "/about"
    );

    console.log("Judge0 connection successful:", data);

    res.json({
      success: true,
      backend: "working",
      compiler: "reachable",
      compilerVersion: data.version,
      compilerHomepage: data.homepage
    });

  } catch (error) {
    console.error("Compiler health error:", error.message);

    res.status(502).json({
      success: false,
      backend: "working",
      compiler: "unreachable",
      error: error.message
    });
  }
});

// ==========================================
// SUBMIT C++ CODE
// ==========================================

app.post("/api/submissions", async (req, res) => {
  try {
    const {
      source_code,
      stdin = ""
    } = req.body || {};

    if (
      typeof source_code !== "string" ||
      !source_code.trim()
    ) {
      return res.status(400).json({
        success: false,
        error: "Please enter valid C++ code."
      });
    }

    if (
      typeof stdin !== "string" ||
      source_code.length > 50000 ||
      stdin.length > 10000
    ) {
      return res.status(400).json({
        success: false,
        error: "Code or input exceeds the allowed size."
      });
    }

    console.log("================================");
    console.log("New C++ submission received");
    console.log("Sending code to Judge0...");
    console.log("================================");

    const data = await judgeRequest(
      JUDGE0_URL +
      "/submissions/?base64_encoded=false&wait=false",
      {
        method: "POST",
        body: JSON.stringify({
          source_code: source_code,
          language_id: LANGUAGE_ID,
          stdin: stdin,
          cpu_time_limit: 5,
          wall_time_limit: 10,
          memory_limit: 128000
        })
      }
    );

    if (!data.token) {
      throw new Error(
        "Judge0 did not return a submission token."
      );
    }

    console.log("Submission token:", data.token);

    return res.status(201).json({
      success: true,
      token: data.token,
      message: "Code submitted successfully."
    });

  } catch (error) {
    console.error("SUBMISSION ERROR:", error.message);

    return res.status(502).json({
      success: false,
      error: "Unable to submit code to Judge0.",
      details: error.message
    });
  }
});

// ==========================================
// GET EXECUTION RESULT
// ==========================================

app.get("/api/submissions/:token", async (req, res) => {
  try {
    const token = req.params.token;

    if (!/^[a-zA-Z0-9-]+$/.test(token)) {
      return res.status(400).json({
        success: false,
        error: "Invalid submission token."
      });
    }

    const data = await judgeRequest(
      JUDGE0_URL +
      "/submissions/" +
      encodeURIComponent(token) +
      "?base64_encoded=false",
      {
        method: "GET"
      }
    );

    return res.json({
      success: true,
      token: data.token,
      status: data.status,
      stdout: data.stdout,
      stderr: data.stderr,
      compile_output: data.compile_output,
      message: data.message,
      time: data.time,
      memory: data.memory
    });

  } catch (error) {
    console.error("RESULT ERROR:", error.message);

    return res.status(502).json({
      success: false,
      error: "Unable to retrieve execution result.",
      details: error.message
    });
  }
});

// ==========================================
// UNKNOWN API ROUTES
// ==========================================

app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    error: "API endpoint not found.",
    path: req.originalUrl
  });
});

// ==========================================
// GLOBAL ERROR HANDLER
// ==========================================

app.use((error, req, res, next) => {
  console.error("SERVER ERROR:", error);

  res.status(500).json({
    success: false,
    error: "Internal backend error."
  });
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, "0.0.0.0", () => {
  console.log("--------------------------------");
  console.log("CODEFLOW BACKEND STARTED");
  console.log("Port:", PORT);
  console.log("Judge0 URL:", JUDGE0_URL);
  console.log("Language: C++17");
  console.log("--------------------------------");
});

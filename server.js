
const express = require("express");
const cors = require("cors");

const app = express();

const PORT = process.env.PORT || 10000;

const JUDGE0_URL = (
  process.env.JUDGE0_API_URL || "https://ce.judge0.com"
).replace(/\/+$/, "");

// -------------------------------
// MIDDLEWARE
// -------------------------------

app.use(cors({
  origin: process.env.ALLOWED_ORIGIN || "*",
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type"]
}));

app.use(express.json({
  limit: "100kb"
}));

// -------------------------------
// JUDGE0 HEADERS
// -------------------------------

function judgeHeaders() {

  const headers = {
    "Content-Type": "application/json"
  };

  if (process.env.JUDGE0_AUTH_TOKEN) {
    headers["X-Auth-Token"] =
      process.env.JUDGE0_AUTH_TOKEN;
  }

  return headers;
}

// -------------------------------
// ERROR HANDLER
// -------------------------------

function getErrorDetails(error) {

  return {
    message: error.message,
    code: error.cause?.code || "UNKNOWN",
    cause: error.cause?.message || null
  };

}

// -------------------------------
// HOME ROUTE
// -------------------------------

app.get("/", (req, res) => {

  res.json({
    success: true,
    message: "CodeFlow C++ Backend is running!",
    language: "C++17",
    compiler: "Judge0",
    version: "1.0.1"
  });

});

// -------------------------------
// COMPILER HEALTH CHECK
// -------------------------------

app.get("/api/compiler-health", async (req, res) => {

  try {

    const response = await fetch(
      `${JUDGE0_URL}/about`,
      {
        method: "GET",
        headers: judgeHeaders(),
        signal: AbortSignal.timeout(10000)
      }
    );

    const body = await response.text();

    console.log(
      "Judge0 health status:",
      response.status
    );

    res.status(response.ok ? 200 : 502).json({

      backend: "working",

      compiler: response.ok
        ? "reachable"
        : "error",

      compilerHttpStatus: response.status,

      compilerResponse: body

    });

  } catch (error) {

    console.error(
      "Judge0 health check failed:",
      getErrorDetails(error)
    );

    res.status(502).json({

      backend: "working",

      compiler: "unreachable",

      error: error.message,

      errorCode:
        error.cause?.code || "UNKNOWN",

      details:
        error.cause?.message || null

    });

  }

});

// -------------------------------
// SUBMIT C++ CODE
// -------------------------------

app.post("/api/submissions", async (req, res) => {

  try {

    const {
      source_code,
      stdin = ""
    } = req.body || {};

    // Validate source code

    if (
      typeof source_code !== "string" ||
      !source_code.trim()
    ) {

      return res.status(400).json({

        success: false,

        error: "Please provide valid C++ source code."

      });

    }

    // Validate custom input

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

    console.log(
      "Submitting C++ program to Judge0..."
    );

    // Send code to Judge0

    const response = await fetch(

      `${JUDGE0_URL}/submissions?base64_encoded=false&wait=false`,

      {

        method: "POST",

        headers: judgeHeaders(),

        body: JSON.stringify({

          source_code: source_code,

          language_id: 54,

          stdin: stdin,

          cpu_time_limit: 5,

          wall_time_limit: 10,

          memory_limit: 128000

        }),

        signal: AbortSignal.timeout(15000)

      }

    );

    const data = await response.json();

    if (!response.ok) {

      console.error(
        "Judge0 submission error:",
        data
      );

      return res.status(response.status).json({

        success: false,

        error: "Judge0 rejected the submission.",

        details: data

      });

    }

    if (!data.token) {

      throw new Error(
        "Judge0 did not return a submission token."
      );

    }

    console.log(
      "Submission successful:",
      data.token
    );

    res.status(201).json({

      success: true,

      token: data.token,

      message: "C++ code submitted successfully."

    });

  } catch (error) {

    console.error(
      "Submission failed:",
      getErrorDetails(error)
    );

    res.status(502).json({

      success: false,

      error: "Unable to connect to the compiler service.",

      details: getErrorDetails(error)

    });

  }

});

// -------------------------------
// GET EXECUTION RESULT
// -------------------------------

app.get(
  "/api/submissions/:token",
  async (req, res) => {

    try {

      const token = req.params.token;

      // Validate token

      if (
        !/^[a-zA-Z0-9-]+$/.test(token)
      ) {

        return res.status(400).json({

          success: false,

          error: "Invalid submission token."

        });

      }

      // Request result from Judge0

      const response = await fetch(

        `${JUDGE0_URL}/submissions/${encodeURIComponent(token)}?base64_encoded=false`,

        {

          method: "GET",

          headers: judgeHeaders(),

          signal: AbortSignal.timeout(15000)

        }

      );

      const data = await response.json();

      if (!response.ok) {

        console.error(
          "Judge0 result error:",
          data
        );

        return res.status(response.status).json({

          success: false,

          error: "Unable to retrieve execution result.",

          details: data

        });

      }

      // Return actual execution information

      res.json({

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

      console.error(
        "Result retrieval failed:",
        getErrorDetails(error)
      );

      res.status(502).json({

        success: false,

        error: "Unable to retrieve compiler result.",

        details: getErrorDetails(error)

      });

    }

  }

);

// -------------------------------
// SERVER START
// -------------------------------

app.listen(PORT, "0.0.0.0", () => {

  console.log("--------------------------------");

  console.log("CodeFlow Backend Started");

  console.log("Port:", PORT);

  console.log("Judge0 URL:", JUDGE0_URL);

  console.log("--------------------------------");

});

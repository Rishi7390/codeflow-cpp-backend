
const express = require("express");
const cors = require("cors");

const app = express();

app.use(cors({
  origin: process.env.ALLOWED_ORIGIN || "*"
}));

app.use(express.json({ limit: "100kb" }));

const PORT = process.env.PORT || 10000;

const JUDGE0_URL =
  (process.env.JUDGE0_API_URL || "https://ce.judge0.com")
  .replace(/\/$/, "");

function judgeHeaders() {
  const headers = {
    "Content-Type": "application/json"
  };

  if (process.env.JUDGE0_AUTH_TOKEN) {
    headers["X-Auth-Token"] = process.env.JUDGE0_AUTH_TOKEN;
  }

  return headers;
}

// Backend health check
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "CodeFlow C++ Backend is running!",
    language: "C++17"
  });
});

// Submit C++ program
app.post("/api/submissions", async (req, res) => {
  try {
    const { source_code, stdin = "" } = req.body;

    if (
      typeof source_code !== "string" ||
      !source_code.trim()
    ) {
      return res.status(400).json({
        error: "Please provide valid C++ source code."
      });
    }

    if (
      typeof stdin !== "string" ||
      source_code.length > 50000 ||
      stdin.length > 10000
    ) {
      return res.status(400).json({
        error: "Code or input exceeds the allowed size."
      });
    }

    const response = await fetch(
      `${JUDGE0_URL}/submissions?base64_encoded=false&wait=false`,
      {
        method: "POST",
        headers: judgeHeaders(),
        body: JSON.stringify({
          source_code,
          language_id: 54,
          stdin,
          cpu_time_limit: 5,
          wall_time_limit: 10,
          memory_limit: 128000
        }),
        signal: AbortSignal.timeout(15000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: "Judge0 submission failed.",
        details: data
      });
    }

    res.status(201).json({
      success: true,
      token: data.token,
      message: "C++ program submitted successfully."
    });

  } catch (error) {
    console.error("Submission error:", error);

    res.status(502).json({
      error: "Unable to connect to the compiler service.",
      details: error.message
    });
  }
});

// Get execution result
app.get("/api/submissions/:token", async (req, res) => {
  try {
    const token = req.params.token;

    if (!/^[a-zA-Z0-9-]+$/.test(token)) {
      return res.status(400).json({
        error: "Invalid submission token."
      });
    }

    const response = await fetch(
      `${JUDGE0_URL}/submissions/${encodeURIComponent(token)}?base64_encoded=false`,
      {
        headers: judgeHeaders(),
        signal: AbortSignal.timeout(15000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: "Unable to retrieve execution result.",
        details: data
      });
    }

    res.json({
      success: true,
      status: data.status,
      stdout: data.stdout,
      stderr: data.stderr,
      compile_output: data.compile_output,
      message: data.message,
      time: data.time,
      memory: data.memory
    });

  } catch (error) {
    console.error("Result error:", error);

    res.status(502).json({
      error: "Unable to retrieve compiler result.",
      details: error.message
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`CodeFlow backend running on port ${PORT}`);
});

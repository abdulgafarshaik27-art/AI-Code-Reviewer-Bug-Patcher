const Groq = require("groq-sdk");

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY
});

async function analyzeCode(diff) {
  if (!diff?.trim()) {
    return {
      verdict: "APPROVE",
      issues: []
    };
  }

  try {
    const res = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: "You are a code reviewer. Return only JSON."
        },
        {
          role: "user",
          content: `
Find bugs and security issues in this git diff.

Diff:
${diff}

Return JSON format:
{
  "verdict": "APPROVE or REQUEST_CHANGES",
  "issues": [
    {
      "severity": "high",
      "title": "Issue title",
      "description": "Problem explanation",
      "fix": "Suggested fix"
    }
  ]
}`
        }
      ]
    });

    return JSON.parse(res.choices[0].message.content);

  } catch (err) {
    return {
      verdict: "ERROR",
      error: err.message
    };
  }
}

module.exports = { analyzeCode };
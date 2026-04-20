import os
import json
import time
from flask import Flask, request, jsonify
from flask_cors import CORS
import anthropic

app = Flask(__name__)
CORS(app)

client = anthropic.Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY"))

# Secret token the extension must send — set this in Railway environment variables
API_TOKEN = os.environ.get("DPT_API_TOKEN", "")

# ===================== RATE LIMITING =====================
# These run in memory — they reset if the server restarts, which is fine

MAX_REQUESTS_PER_HOUR = int(os.environ.get("MAX_REQUESTS_PER_HOUR", "20"))
MAX_REQUESTS_PER_DAY = int(os.environ.get("MAX_REQUESTS_PER_DAY", "1000"))

# Stores: { ip_address: [timestamp, timestamp, ...] }
ip_requests = {}

# Global daily counter
daily_count = 0
daily_reset_time = time.time() + 86400  # resets every 24 hours


def check_rate_limit(ip):
    """Returns True if the request is allowed, False if rate limited."""
    global daily_count, daily_reset_time

    now = time.time()

    # Reset daily counter every 24 hours
    if now > daily_reset_time:
        daily_count = 0
        daily_reset_time = now + 86400

    # Check global daily cap
    if daily_count >= MAX_REQUESTS_PER_DAY:
        return False

    # Check per-IP hourly limit
    if ip not in ip_requests:
        ip_requests[ip] = []

    # Remove timestamps older than 1 hour
    one_hour_ago = now - 3600
    ip_requests[ip] = [t for t in ip_requests[ip] if t > one_hour_ago]

    if len(ip_requests[ip]) >= MAX_REQUESTS_PER_HOUR:
        return False

    # Allow the request
    ip_requests[ip].append(now)
    daily_count += 1
    return True


def get_client_ip():
    """Get the real client IP, even behind proxies."""
    if request.headers.get("X-Forwarded-For"):
        return request.headers["X-Forwarded-For"].split(",")[0].strip()
    return request.remote_addr or "unknown"


# ===================== AI PROMPT =====================

SYSTEM_PROMPT = """You are a safety advisor that checks text before someone posts it publicly. Respond ONLY with valid JSON, nothing else.

Return this exact structure:

{
  "should_warn": true or false,
  "risk_level": "none", "low", "medium", or "high",
  "headline": "One short punchy sentence about the main risk. Speak like a friend, not a lawyer. Example: 'You're naming your boss — this could get you fired.' If safe, leave empty.",
  "screenshot_test": "One sentence: what happens if the worst person sees a screenshot of this? Their boss, their mom, a future employer. If safe, leave empty.",
  "suggested_rewrite": "A rewritten version that says the same thing safely. Keep their voice. If safe, leave empty."
}

Rules:
- Only warn if there is REAL risk. Normal opinions, mild language, casual posts = no warning.
- Slurs are ALWAYS high risk.
- Naming people/companies + negative claims = high risk.
- Threats = always high risk.
- Venting about work with identifiable details = medium/high risk.
- Profanity alone is NOT risky. Context matters.
- Keep headline under 15 words.
- Keep screenshot_test under 20 words.
- Keep rewrite concise and natural, not corporate.
- Same language as the user's text."""


# ===================== ROUTES =====================

@app.route("/", methods=["GET"])
def health():
    return jsonify({"status": "ok", "service": "dont-post-this-backend"})


@app.route("/analyze", methods=["POST"])
def analyze():
    try:
        # Check secret token
        if API_TOKEN:
            provided_token = request.headers.get("X-DPT-Token", "")
            if provided_token != API_TOKEN:
                return jsonify({"error": "Unauthorized"}), 403

        # Check rate limit
        client_ip = get_client_ip()
        if not check_rate_limit(client_ip):
            # Don't block the user's post — just skip the check
            return jsonify({
                "should_warn": False,
                "risk_level": "none",
                "headline": "",
                "screenshot_test": "",
                "suggested_rewrite": ""
            })

        data = request.get_json()
        if not data or "text" not in data:
            return jsonify({"error": "No text provided"}), 400

        text = str(data["text"]).strip()

        if len(text) < 3:
            return jsonify({
                "should_warn": False,
                "risk_level": "none",
                "headline": "",
                "screenshot_test": "",
                "suggested_rewrite": ""
            })

        # Cap text length to control costs
        if len(text) > 5000:
            text = text[:5000]

        message = client.messages.create(
            model="claude-haiku-4-5-20251001",
            max_tokens=512,
            system=SYSTEM_PROMPT,
            messages=[
                {
                    "role": "user",
                    "content": "Check this text someone is about to post:\n\n" + text
                }
            ]
        )

        response_text = message.content[0].text.strip()

        # Clean markdown code fences if present
        if response_text.startswith("```"):
            response_text = response_text.split("\n", 1)[-1]
            if response_text.endswith("```"):
                response_text = response_text[:-3]
            response_text = response_text.strip()

        result = json.loads(response_text)
        return jsonify(result)

    except json.JSONDecodeError:
        return jsonify({
            "should_warn": False,
            "risk_level": "none",
            "headline": "",
            "screenshot_test": "",
            "suggested_rewrite": ""
        }), 200

    except Exception as e:
        print(f"Error: {str(e)}")
        return jsonify({
            "should_warn": False,
            "risk_level": "none",
            "headline": "",
            "screenshot_test": "",
            "suggested_rewrite": ""
        }), 200


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port)

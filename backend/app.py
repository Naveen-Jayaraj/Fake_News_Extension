from flask import Flask, request, jsonify
from flask_cors import CORS
from flask_jwt_extended import (
    JWTManager, create_access_token,
    jwt_required, get_jwt_identity
)
import sqlite3
import bcrypt
import json
from datetime import datetime, timedelta

from scraper import TRUSTED_SITES, search_news, extract_text_from_url
from ml_engine import evaluate_news
from factcheck import get_google_factcheck_score

app = Flask(__name__)
CORS(app)
APP_DEBUG = True

# Strong JWT secret (32+ chars)
app.config["JWT_SECRET_KEY"] = "THIS_IS_A_SUPER_LONG_SECRET_KEY_12345678901234567890"
# Keep users logged in for extension workflows.
app.config["JWT_ACCESS_TOKEN_EXPIRES"] = timedelta(days=7)
jwt = JWTManager(app)


# -----------------------------
# DATABASE INIT
# -----------------------------
def init_db():
    conn = sqlite3.connect("database.db")
    cur = conn.cursor()

    cur.execute("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE,
        password TEXT,
        created_at TEXT
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS news_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        title TEXT,
        text TEXT,
        url TEXT,
        score REAL,
        label TEXT,
        reason TEXT,
        scraping_score REAL,
        google_factcheck_score REAL,
        evidence_links TEXT,
        google_factcheck_links TEXT,
        timestamp TEXT
    )
    """)

    # Lightweight migration support for existing DB files.
    cur.execute("PRAGMA table_info(news_logs)")
    existing_columns = {row[1] for row in cur.fetchall()}
    required_columns = {
        "reason": "TEXT",
        "scraping_score": "REAL",
        "google_factcheck_score": "REAL",
        "evidence_links": "TEXT",
        "google_factcheck_links": "TEXT",
    }
    for name, col_type in required_columns.items():
        if name not in existing_columns:
            cur.execute(f"ALTER TABLE news_logs ADD COLUMN {name} {col_type}")

    conn.commit()
    conn.close()

init_db()

def _get_json_payload():
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return None
    return data


# -----------------------------
# REGISTER
# -----------------------------
@app.route("/register", methods=["POST"])
def register():
    data = _get_json_payload()
    if data is None:
        return jsonify({"msg": "Invalid JSON payload"}), 400

    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    if not email or not password:
        return jsonify({"msg": "Email and password are required"}), 400

    hashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt())

    conn = sqlite3.connect("database.db")
    cur = conn.cursor()

    try:
        cur.execute(
            "INSERT INTO users (email, password, created_at) VALUES (?, ?, ?)",
            (email, hashed, str(datetime.now()))
        )
        conn.commit()
        return jsonify({"msg": "User created"})
    except:
        return jsonify({"msg": "User already exists"}), 400
    finally:
        conn.close()


# -----------------------------
# LOGIN
# -----------------------------
@app.route("/login", methods=["POST"])
def login():
    data = _get_json_payload()
    if data is None:
        return jsonify({"msg": "Invalid JSON payload"}), 400

    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    if not email or not password:
        return jsonify({"msg": "Email and password are required"}), 400

    conn = sqlite3.connect("database.db")
    cur = conn.cursor()

    cur.execute("SELECT id, password FROM users WHERE email=?", (email,))
    user = cur.fetchone()
    conn.close()

    if user:
        stored_hash = user[1]
        if isinstance(stored_hash, str):
            stored_hash = stored_hash.encode()
        if bcrypt.checkpw(password.encode(), stored_hash):
            token = create_access_token(identity=str(user[0]))  # identity as string
            return jsonify({"token": token})

    return jsonify({"msg": "Invalid credentials"}), 401


# -----------------------------
# CHECK NEWS (SCRAPER + ML)
# -----------------------------
@app.route("/check-news", methods=["POST"])
@jwt_required()
def check_news():
    user_id = int(get_jwt_identity())  # convert back to int

    data = _get_json_payload()
    if data is None:
        return jsonify({"msg": "Invalid JSON payload"}), 400

    title = (data.get("title") or "").strip()
    text = (data.get("text") or "").strip()
    url = (data.get("url") or "").strip()
    if APP_DEBUG:
        print(
            f"[APP] /check-news title_len={len(title)} text_len={len(text)} url_present={bool(url)}",
            flush=True
        )

    if not any([title, text, url]):
        return jsonify({
            "msg": "Missing article data. Send at least one of: title, text, url."
        }), 400

    # If client only sends URL/title, recover article text from URL.
    if not text and url:
        text = (extract_text_from_url(url) or "").strip()

    # 1) Get evidence links from trusted sources
    query_title = title or text[:140]
    links = search_news(query_title) if query_title else []
    if APP_DEBUG:
        print(f"[APP] /check-news trusted links count={len(links)}", flush=True)

    # 2) Extract evidence text
    evidence_texts = []
    for link in links:
        article_text = extract_text_from_url(link)
        if article_text:
            evidence_texts.append(article_text)

    # 3) ML similarity scoring (scraping component)
    scraping_score = evaluate_news(text, evidence_texts)

    # Optional trusted-domain bonus
    for link in links:
        if any(dom in link.lower() for dom in TRUSTED_SITES):
            scraping_score += 0.3

    scraping_score = round(min(scraping_score, 10), 2)

    # 4) Google Fact Check component
    google_query = title or text[:280]
    google_data = get_google_factcheck_score(google_query)
    google_score = float(google_data.get("score", 5.0))

    # 5) Final weighted score: 50% scraping + 50% Google Fact Check
    score = round((scraping_score * 0.5) + (google_score * 0.5), 2)
    label = "Likely True" if score >= 5 else "Fake"
    if APP_DEBUG:
        print(
            f"[APP] component_scores scraping={scraping_score} google={google_score} final={score}",
            flush=True
        )

    # 6) Explainable reason
    if score < 5:
        reason = (
            f"Final score is low (50% Google + 50% scraping). "
            f"Google: {google_data.get('reason', 'No signal')}; "
            f"Scraping signal is weak."
        )
    else:
        reason = (
            f"Final score is high (50% Google + 50% scraping). "
            f"Google: {google_data.get('reason', 'No signal')}; "
            f"Scraping signal is strong."
        )

    # 7) Save log
    conn = sqlite3.connect("database.db")
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO news_logs 
        (
            user_id, title, text, url, score, label, reason,
            scraping_score, google_factcheck_score, evidence_links,
            google_factcheck_links, timestamp
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        user_id,
        title,
        text,
        url,
        score,
        label,
        reason,
        scraping_score,
        google_score,
        json.dumps(links[:5]),
        json.dumps(google_data.get("links", [])),
        str(datetime.now())
    ))
    conn.commit()
    conn.close()

    return jsonify({
        "score": score,
        "scraping_score": scraping_score,
        "google_factcheck_score": google_score,
        "label": label,
        "reason": reason,
        "evidence_links": links[:5],
        "evidence_count": len(evidence_texts),
        "google_factcheck_links": google_data.get("links", []),
        "google_claims_count": google_data.get("matched_claims", 0),
        "google_review_count": google_data.get("review_count", 0)
    })


# -----------------------------
# USER HISTORY
# -----------------------------
@app.route("/history", methods=["GET"])
@jwt_required()
def history():
    user_id = int(get_jwt_identity())

    conn = sqlite3.connect("database.db")
    cur = conn.cursor()

    cur.execute("""
        SELECT
            title, score, label, reason, scraping_score, google_factcheck_score,
            evidence_links, google_factcheck_links, timestamp
        FROM news_logs
        WHERE user_id=?
        ORDER BY timestamp DESC
    """, (user_id,))

    rows = cur.fetchall()
    conn.close()

    data = []
    for r in rows:
        evidence_links = []
        google_links = []
        try:
            evidence_links = json.loads(r[6]) if r[6] else []
        except Exception:
            evidence_links = []
        try:
            google_links = json.loads(r[7]) if r[7] else []
        except Exception:
            google_links = []

        data.append({
            "title": r[0],
            "score": r[1],
            "label": r[2],
            "reason": r[3],
            "scraping_score": r[4],
            "google_factcheck_score": r[5],
            "evidence_links": evidence_links,
            "google_factcheck_links": google_links,
            "time": r[8]
        })

    return jsonify(data)


# -----------------------------
# HEALTH CHECK
# -----------------------------
@app.route("/")
def home():
    return "Fake News Detection Backend Running"


# -----------------------------
# RUN
# -----------------------------
if __name__ == "__main__":
    app.run(debug=True)

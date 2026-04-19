import os
import requests

FACTCHECK_DEBUG = True

GOOGLE_FACTCHECK_API_KEY = os.getenv(
    "GOOGLE_FACTCHECK_API_KEY",
    "AIzaSyCbS6xtpy0R2cW7nu6P7UvHulGbO90oO8U"
)
GOOGLE_FACTCHECK_ENDPOINT = "https://factchecktools.googleapis.com/v1alpha1/claims:search"


def _clamp_score(value):
    return max(0.0, min(10.0, float(value)))


def _safe_float(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _score_from_numeric_rating(review_rating):
    if not isinstance(review_rating, dict):
        return None

    value = _safe_float(review_rating.get("ratingValue"))
    if value is None:
        return None

    best = _safe_float(review_rating.get("bestRating"))
    worst = _safe_float(review_rating.get("worstRating"))

    if best is not None and worst is not None and best != worst:
        normalized = ((value - worst) / (best - worst)) * 10
        return _clamp_score(normalized)

    if best is not None and best != 0:
        normalized = (value / best) * 10
        return _clamp_score(normalized)

    if 0 <= value <= 1:
        return _clamp_score(value * 10)
    if 0 <= value <= 10:
        return _clamp_score(value)
    if 0 <= value <= 100:
        return _clamp_score(value / 10)

    return None


def _score_from_textual_rating(text):
    t = (text or "").lower().strip()
    if not t:
        return None

    strong_false = [
        "false", "fake", "hoax", "scam", "misleading",
        "incorrect", "not true", "pants on fire"
    ]
    partial_false = ["mostly false", "partly false", "half false"]
    mixed = ["mixed", "partly true", "half true"]
    strong_true = ["true", "correct", "accurate", "verified", "mostly true"]

    if any(term in t for term in strong_false):
        return 1.5
    if any(term in t for term in partial_false):
        return 3.0
    if any(term in t for term in mixed):
        return 5.0
    if any(term in t for term in strong_true):
        return 8.5
    return None


def get_google_factcheck_score(query):
    query = (query or "").strip()
    if not query:
        return {
            "score": 5.0,
            "reason": "No query available for Google Fact Check",
            "matched_claims": 0,
            "review_count": 0,
            "links": []
        }

    if not GOOGLE_FACTCHECK_API_KEY:
        return {
            "score": 5.0,
            "reason": "Google Fact Check API key missing",
            "matched_claims": 0,
            "review_count": 0,
            "links": []
        }

    params = {
        "query": query[:300],
        "languageCode": "en",
        "pageSize": 10,
        "key": GOOGLE_FACTCHECK_API_KEY
    }

    try:
        res = requests.get(GOOGLE_FACTCHECK_ENDPOINT, params=params, timeout=8)
        if FACTCHECK_DEBUG:
            print(f"[FACTCHECK] query={query[:120]}", flush=True)
            print(f"[FACTCHECK] HTTP status={res.status_code}", flush=True)

        if res.status_code != 200:
            return {
                "score": 5.0,
                "reason": f"Google Fact Check unavailable (HTTP {res.status_code})",
                "matched_claims": 0,
                "review_count": 0,
                "links": []
            }

        data = res.json()
    except Exception as e:
        if FACTCHECK_DEBUG:
            print(f"[FACTCHECK] request error: {e}", flush=True)
        return {
            "score": 5.0,
            "reason": "Google Fact Check request failed",
            "matched_claims": 0,
            "review_count": 0,
            "links": []
        }

    claims = data.get("claims", []) or []
    links = []
    seen = set()
    review_scores = []

    for claim in claims:
        for review in claim.get("claimReview", []) or []:
            link = (review.get("url") or "").strip()
            if link and link not in seen:
                links.append(link)
                seen.add(link)

            rating = review.get("reviewRating", {}) or {}
            textual = " ".join([
                review.get("textualRating", "") or "",
                rating.get("alternateName", "") or ""
            ]).strip()

            score_text = _score_from_textual_rating(textual)
            score_num = _score_from_numeric_rating(rating)

            if score_text is not None and score_num is not None:
                review_scores.append(round((score_num * 0.7) + (score_text * 0.3), 2))
            elif score_num is not None:
                review_scores.append(round(score_num, 2))
            elif score_text is not None:
                review_scores.append(round(score_text, 2))

    if not review_scores:
        return {
            "score": 5.0,
            "reason": "Google Fact Check returned no rated reviews",
            "matched_claims": len(claims),
            "review_count": 0,
            "links": links[:5]
        }

    final = round(sum(review_scores) / len(review_scores), 2)

    if final >= 6.5:
        reason = "Google Fact Check reviews lean true"
    elif final <= 4.0:
        reason = "Google Fact Check reviews lean false"
    else:
        reason = "Google Fact Check reviews are mixed/unclear"

    if FACTCHECK_DEBUG:
        print(f"[FACTCHECK] matched_claims={len(claims)} review_count={len(review_scores)}", flush=True)
        print(f"[FACTCHECK] score={final}", flush=True)

    return {
        "score": final,
        "reason": reason,
        "matched_claims": len(claims),
        "review_count": len(review_scores),
        "links": links[:5]
    }

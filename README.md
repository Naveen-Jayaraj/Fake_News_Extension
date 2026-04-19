# Fake News Detection System (SEAD Project)

![Fake News Extension](https://img.shields.io/badge/Project-Fact_Checker-blue)
![Version](https://img.shields.io/badge/version-1.0.0-green)

A production-grade misinformation fact-checking system consisting of a secure FastAPI/Flask backend and a Chrome Extension frontend. The system evaluates news articles or text excerpts using a hybrid approach: machine learning based similarity scoring with trusted news sources and Google Fact Check API integration.

## 🚀 Features
- **Real-Time Analysis**: Validate claims and news articles directly from your browser.
- **Hybrid Scoring Engine**: Combines scraping-based similarity checks against reliable sources with Google Fact Check APIs.
- **Evidence Retrieval**: Provide top 5 trusted links supporting or disputing the claims.
- **User History**: Keep a log of all previously checked articles per account.
- **Explainability**: Offers text-based explanations for why a claim is seen as true, false, or mixed.
- **Modern Extension UI**: Pop-up Chrome extension with an interactive design to display metric scores, evidence links, and hints.

---

## 🏗️ Architecture Design

The system follows a classic Client-Server architecture separated into a browser extension and a backend microservice.

```mermaid
graph TD
    Client[Chrome Extension] -->|Auth & Payloads| API[Flask Backend API]
    API -->|Read/Write| DB[(SQLite Database)]
    API -->|Fetch Evidence| DDG[DuckDuckGo Scraper]
    DDG --> TrustedSites[Trusted News Sources]
    API -->|Fact Validate| GFCA[Google Fact Check API]
    API --> ML[ML Text Similarity Engine]
```

---

## ⚙️ Component Diagram

This details the specific components making up the backend engine and their interactions.

```mermaid
classDiagram
    class FlaskApp {
        +/register
        +/login
        +/check-news
        +/history
    }
    class Scraper {
        +search_news(title) list~string~
        +extract_text_from_url(url) string
    }
    class MLEngine {
        +evaluate_news(text, evidence_texts) float
    }
    class FactCheck {
        +get_google_factcheck_score(query) dict
    }
    class Database {
        +users table
        +news_logs table
    }

    FlaskApp --> Scraper : Fetches Trusted Sites
    FlaskApp --> MLEngine : Semantic Similarity Scoring
    FlaskApp --> FactCheck : Validates against active claims
    FlaskApp --> Database : Logs Requests & Users
```

---

## 📊 Sequence Diagram: Fact Checking Flow

```mermaid
sequenceDiagram
    participant User
    participant Ext as Chrome Extension
    participant API as Backend (app.py)
    participant Scrap as Scraper
    participant ML as ML Engine
    participant GFCA as Google FactCheck API
    participant DB as SQLite DB

    User->>Ext: Selects text & clicks "Scan Article"
    Ext->>API: POST /check-news {text, title, url} + JWT
    API->>Scrap: search_news(title)
    Scrap-->>API: returns top 5 trusted URLs
    API->>Scrap: extract_text_from_url(urls)
    Scrap-->>API: returns evidence texts
    API->>ML: evaluate_news(text, evidence_texts)
    ML-->>API: returns scraping_score
    API->>GFCA: get_google_factcheck_score(query)
    GFCA-->>API: returns factcheck_score & links
    API->>API: Aggregates Final Score
    API->>DB: Saves user_id, scores, text, logic
    DB-->>API: Confirmed
    API-->>Ext: JSON {score, reason, evidence, etc.}
    Ext-->>User: Renders UI meters and insights
```

---

## 💻 Tech Stack
* **Backend Framework:** Python Flask, Flask-CORS, Flask-JWT-Extended
* **Database:** SQLite3
* **Machine Learning Context:** `ml_engine.py` (NLP logic to evaluate news)
* **Scraping Tools:** BeautifulSoup4, Requests
* **External API:** Google Fact Check API
* **Frontend:** HTML5, CSS3, Vanilla JavaScript (Chrome Manifest V3)

---

## 🛠️ Setup & Installation

### 1. Backend Setup

1. Open your terminal and navigate to the `backend` folder.
2. Create a virtual environment and activate it:
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   ```
3. Install dependencies:
   ```bash
   pip install flask flask-cors flask-jwt-extended bcrypt requests beautifulsoup4
   # also install any ml dependencies that ml_engine.py might need (like spacy, scikit-learn, etc.)
   ```
4. Set the Google Fact Check API key (optional but recommended):
   ```bash
   export GOOGLE_FACTCHECK_API_KEY="your_api_key_here"
   ```
5. Run the server:
   ```bash
   python3 app.py
   # The server will run on http://localhost:5000
   ```

### 2. Chrome Extension Setup

1. Open Google Chrome.
2. Navigate to `chrome://extensions/`.
3. Toggle on **Developer Mode** in the top right corner.
4. Click **Load unpacked** in the top left.
5. Select the `fake-news-extension` folder.
6. The extension is now installed. Pin it to your browser toolbar for quick access.

---

## 📡 API Endpoints Reference

### User Authentication
- `POST /register`: Registers a new user. Expects `email` and `password`. Returns `{ msg: "User created" }`.
- `POST /login`: Authenticates a user. Expects `email` and `password`. Returns `{ token: "<JWT>" }`.

### Core Functions
- `POST /check-news` *(Requires JWT)*: Validates the news text.
    - **Payload:** `{ title: "Optional", text: "Mandatory if no URL", url: "Optional" }`
    - **Response:** Final score, explanations, scraping scores, Google fact-check scores, and evidence links.
- `GET /history` *(Requires JWT)*: Retrieves the analysis history of the signed-in user.
- `GET /`: Health check endpoint.

---

## 🧩 System Modules Detail

1. **`app.py`:** The main entry point for the backend. Hosts the REST APIs, manages JWT authentication and talks to SQLite. Routes incoming text to the scraping module and Google Fact Checks, then combines the scores.
2. **`scraper.py`:** Uses DuckDuckGo to search for the provided claims in trusted sources (e.g., Reuters, BBC, AltNews, BOOM, AP). It extracts paragraphs and cleans texts utilizing `BeautifulSoup4`.
3. **`factcheck.py`:** Integrates with the `factchecktools.googleapis.com` API to pull rated claims (e.g. "Pants on Fire", "Mostly False") and normalizes these diverse ratings into a standardized `0-10` score.
4. **`ml_engine.py`:** Houses similarity scoring logic comparing user input with the text retrieved from trusted websites to establish authenticity.
5. **Extension (`popup.html/js/css`):** Controls user sessions, locally validates text/length readability scores, extracts keywords natively, maintains draft histories, and displays final responses using custom visual meters.

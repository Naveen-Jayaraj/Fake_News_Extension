import requests
from bs4 import BeautifulSoup
from urllib.parse import parse_qs, unquote, urljoin, urlparse

SCRAPER_DEBUG = True

TRUSTED_SITES = [
    # Fact-checking
    "altnews.in",
    "boomlive.in",
    "factly.in",
    "newschecker.in",
    "vishvasnews.com",
    "thequint.com/news/webqoof",
    "indiatoday.in/fact-check",
    "factcheck.pib.gov.in",
    "factcheck.afp.com",
    "snopes.com",
    "politifact.com",
    "fullfact.org",

    # Indian national (English)
    "thehindu.com",
    "indianexpress.com",
    "hindustantimes.com",
    "timesofindia.indiatimes.com",
    "livemint.com",
    "business-standard.com",
    "telegraphindia.com",
    "deccanherald.com",
    "ndtv.com",
    "news18.com",
    "indiatoday.in",
    "tribuneindia.com",
    "thenewsminute.com",
    "scroll.in",

    # Indian regional and Hindi
    "bhaskar.com",
    "jagran.com",
    "amarujala.com",
    "livehindustan.com",
    "navbharattimes.indiatimes.com",
    "aajtak.in",
    "abplive.com",
    "manoramaonline.com",
    "mathrubhumi.com",
    "eenadu.net",
    "dailythanthi.com",
    "anandabazar.com",
    "loksatta.com",
    "patrika.com",

    # International and wire services
    "bbc.com",
    "bbc.com/news",
    "reuters.com",
    "apnews.com",
    "afp.com",
    "aljazeera.com",
    "nytimes.com",
    "theguardian.com",
    "dw.com",
    "asia.nikkei.com",
    "bloomberg.com",

    # Additional general sources
    "cnn.com",
    "timesofindia.com"
]

def search_news(title):
    query = title.replace(" ", "+")
    url = f"https://duckduckgo.com/html/?q={query}"
    if SCRAPER_DEBUG:
        print(f"[SCRAPER] search_news title: {title}", flush=True)
        print(f"[SCRAPER] search_news query url: {url}", flush=True)

    headers = {"User-Agent": "Mozilla/5.0"}
    res = requests.get(url, headers=headers)
    if SCRAPER_DEBUG:
        print(f"[SCRAPER] search_news HTTP status: {res.status_code}", flush=True)
    soup = BeautifulSoup(res.text, "html.parser")

    links = []
    seen = set()

    for a in soup.find_all("a", class_="result__a", href=True):
        link = a["href"].strip()
        if link.startswith("//"):
            link = "https:" + link

        parsed = urlparse(link)
        if "duckduckgo.com" in parsed.netloc and parsed.path.startswith("/l/"):
            params = parse_qs(parsed.query)
            uddg = params.get("uddg", [])
            if uddg:
                link = unquote(uddg[0]).strip()
                parsed = urlparse(link)

        if link.startswith("/"):
            link = urljoin("https://duckduckgo.com", link)
            parsed = urlparse(link)

        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            continue

        for site in TRUSTED_SITES:
            if site in link.lower():
                if link not in seen:
                    links.append(link)
                    seen.add(link)

    if SCRAPER_DEBUG:
        print(f"[SCRAPER] trusted links found: {len(links[:5])}", flush=True)
        for i, lnk in enumerate(links[:5], start=1):
            print(f"[SCRAPER] link {i}: {lnk}", flush=True)
        print("-" * 80, flush=True)

    return links[:5]  # top 5 trusted results


def extract_text_from_url(url):
    try:
        headers = {"User-Agent": "Mozilla/5.0"}
        res = requests.get(url, headers=headers, timeout=5)
        if SCRAPER_DEBUG:
            print(f"[SCRAPER] Fetching: {url}", flush=True)
            print(f"[SCRAPER] HTTP status: {res.status_code}", flush=True)
        soup = BeautifulSoup(res.text, "html.parser")

        paragraphs = soup.find_all("p")
        text = " ".join([p.get_text() for p in paragraphs])
        text = " ".join(text.split())
        extracted = text[:5000]

        if SCRAPER_DEBUG:
            preview = extracted[:250]
            print(f"[SCRAPER] Extracted chars: {len(extracted)}", flush=True)
            print(f"[SCRAPER] Preview: {preview}", flush=True)
            print("-" * 80, flush=True)

        return extracted
    except Exception as e:
        if SCRAPER_DEBUG:
            print(f"[SCRAPER] Error while extracting {url}: {e}", flush=True)
            print("-" * 80, flush=True)
        return ""

import json
import os
import time
import threading
from datetime import datetime, timedelta
from urllib.parse import quote_plus

import feedparser
import requests
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

# In-memory storage for watched stocks
watchlist = {}
# Lock for thread-safe watchlist access
watchlist_lock = threading.Lock()

# Cache for news results to avoid hammering APIs
news_cache = {}
CACHE_DURATION = 300  # 5 minutes


def fetch_google_news(query):
    """Fetch news from Google News RSS feed."""
    url = f"https://news.google.com/rss/search?q={quote_plus(query)}&hl=en&gl=US&ceid=US:en"
    try:
        feed = feedparser.parse(url)
        articles = []
        for entry in feed.entries[:15]:
            published = ""
            if hasattr(entry, "published_parsed") and entry.published_parsed:
                published = time.strftime("%Y-%m-%d %H:%M", entry.published_parsed)
            articles.append({
                "title": entry.get("title", ""),
                "link": entry.get("link", ""),
                "source": entry.get("source", {}).get("title", "Google News"),
                "published": published,
                "summary": entry.get("summary", ""),
            })
        return articles
    except Exception as e:
        print(f"Error fetching Google News: {e}")
        return []


def fetch_yahoo_finance_news(ticker):
    """Fetch news from Yahoo Finance RSS feed."""
    url = f"https://feeds.finance.yahoo.com/rss/2.0/headline?s={quote_plus(ticker)}&region=US&lang=en-US"
    try:
        feed = feedparser.parse(url)
        articles = []
        for entry in feed.entries[:10]:
            published = ""
            if hasattr(entry, "published_parsed") and entry.published_parsed:
                published = time.strftime("%Y-%m-%d %H:%M", entry.published_parsed)
            articles.append({
                "title": entry.get("title", ""),
                "link": entry.get("link", ""),
                "source": "Yahoo Finance",
                "published": published,
                "summary": entry.get("summary", ""),
            })
        return articles
    except Exception as e:
        print(f"Error fetching Yahoo Finance news: {e}")
        return []


def fetch_stock_news(ticker):
    """Fetch news for a stock from multiple sources. Uses cache to avoid excessive requests."""
    cache_key = ticker.upper()
    now = time.time()

    if cache_key in news_cache:
        cached_time, cached_data = news_cache[cache_key]
        if now - cached_time < CACHE_DURATION:
            return cached_data

    # Fetch from multiple sources
    google_articles = fetch_google_news(f"{ticker} stock")
    yahoo_articles = fetch_yahoo_finance_news(ticker)

    # Also search for broader market-affecting news
    market_articles = fetch_google_news(f"{ticker} stock market analysis earnings")

    # Combine and deduplicate by title
    all_articles = google_articles + yahoo_articles + market_articles
    seen_titles = set()
    unique_articles = []
    for article in all_articles:
        title_key = article["title"].lower().strip()
        if title_key not in seen_titles:
            seen_titles.add(title_key)
            unique_articles.append(article)

    # Sort by published date (newest first)
    unique_articles.sort(key=lambda x: x.get("published", ""), reverse=True)

    # Cache results
    news_cache[cache_key] = (now, unique_articles)

    return unique_articles


def background_news_updater():
    """Background thread that periodically refreshes news for watched stocks."""
    while True:
        time.sleep(60)  # Check every 60 seconds
        with watchlist_lock:
            tickers = list(watchlist.keys())

        for ticker in tickers:
            try:
                articles = fetch_stock_news(ticker)
                with watchlist_lock:
                    if ticker in watchlist:
                        old_titles = {a["title"] for a in watchlist[ticker].get("articles", [])}
                        new_articles = [a for a in articles if a["title"] not in old_titles]
                        watchlist[ticker]["articles"] = articles
                        watchlist[ticker]["new_count"] = len(new_articles)
                        watchlist[ticker]["last_updated"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            except Exception as e:
                print(f"Error updating {ticker}: {e}")


# Start background updater thread
updater_thread = threading.Thread(target=background_news_updater, daemon=True)
updater_thread.start()


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/search", methods=["GET"])
def search_stock():
    """Search for news about a stock ticker."""
    ticker = request.args.get("ticker", "").strip().upper()
    if not ticker:
        return jsonify({"error": "Please provide a stock ticker"}), 400

    articles = fetch_stock_news(ticker)
    return jsonify({
        "ticker": ticker,
        "articles": articles,
        "count": len(articles),
    })


@app.route("/api/watchlist", methods=["GET"])
def get_watchlist():
    """Get all watched stocks and their latest news."""
    with watchlist_lock:
        result = {}
        for ticker, data in watchlist.items():
            result[ticker] = {
                "articles": data.get("articles", []),
                "new_count": data.get("new_count", 0),
                "last_updated": data.get("last_updated", ""),
                "added_at": data.get("added_at", ""),
            }
    return jsonify(result)


@app.route("/api/watchlist/add", methods=["POST"])
def add_to_watchlist():
    """Add a stock to the watchlist."""
    data = request.get_json()
    ticker = data.get("ticker", "").strip().upper()
    if not ticker:
        return jsonify({"error": "Please provide a stock ticker"}), 400

    with watchlist_lock:
        if ticker in watchlist:
            return jsonify({"message": f"{ticker} is already in your watchlist"}), 200

    # Fetch initial news
    articles = fetch_stock_news(ticker)

    with watchlist_lock:
        watchlist[ticker] = {
            "articles": articles,
            "new_count": 0,
            "last_updated": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "added_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        }

    return jsonify({
        "message": f"{ticker} added to watchlist",
        "ticker": ticker,
        "article_count": len(articles),
    })


@app.route("/api/watchlist/remove", methods=["POST"])
def remove_from_watchlist():
    """Remove a stock from the watchlist."""
    data = request.get_json()
    ticker = data.get("ticker", "").strip().upper()

    with watchlist_lock:
        if ticker in watchlist:
            del watchlist[ticker]
            return jsonify({"message": f"{ticker} removed from watchlist"})

    return jsonify({"error": f"{ticker} not found in watchlist"}), 404


if __name__ == "__main__":
    app.run(debug=True, port=5000)

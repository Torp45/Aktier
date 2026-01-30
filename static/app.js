let currentTicker = "";
let watchlistData = {};

// Initialize
document.addEventListener("DOMContentLoaded", () => {
    loadWatchlist();
    // Auto-refresh watchlist every 60 seconds
    setInterval(loadWatchlist, 60000);

    // Allow Enter key to search
    document.getElementById("ticker-input").addEventListener("keydown", (e) => {
        if (e.key === "Enter") searchStock();
    });
});

async function searchStock() {
    const input = document.getElementById("ticker-input");
    const ticker = input.value.trim().toUpperCase();
    if (!ticker) {
        showToast("Please enter a stock ticker", true);
        return;
    }

    currentTicker = ticker;
    const resultsSection = document.getElementById("search-results");
    const articlesContainer = document.getElementById("search-articles");

    // Show loading state
    resultsSection.style.display = "block";
    document.getElementById("search-ticker").textContent = ticker;
    articlesContainer.innerHTML = `
        <div class="loading">
            <div class="spinner"></div>
            <p>Fetching latest news for ${ticker}...</p>
        </div>
    `;

    // Show the Add button
    const addBtn = document.getElementById("add-btn");
    addBtn.style.display = "inline-block";

    try {
        const response = await fetch(`/api/search?ticker=${encodeURIComponent(ticker)}`);
        const data = await response.json();

        if (data.error) {
            articlesContainer.innerHTML = `<p class="empty-msg">${data.error}</p>`;
            return;
        }

        document.getElementById("result-count").textContent = `${data.count} articles`;
        renderArticles(articlesContainer, data.articles);

        // Update add button state
        if (watchlistData[ticker]) {
            addBtn.textContent = "Already Tracking";
            addBtn.disabled = true;
            addBtn.style.opacity = "0.5";
        } else {
            addBtn.textContent = "+ Add to Watchlist";
            addBtn.disabled = false;
            addBtn.style.opacity = "1";
        }
    } catch (err) {
        articlesContainer.innerHTML = `<p class="empty-msg">Error fetching news. Please try again.</p>`;
        console.error(err);
    }
}

function renderArticles(container, articles) {
    if (!articles || articles.length === 0) {
        container.innerHTML = `<p class="empty-msg">No news found.</p>`;
        return;
    }

    container.innerHTML = articles.map(article => `
        <a href="${escapeHtml(article.link)}" target="_blank" rel="noopener" class="article-card">
            <div class="article-title">${escapeHtml(article.title)}</div>
            <div class="article-meta">
                <span class="article-source">${escapeHtml(article.source)}</span>
                <span>${escapeHtml(article.published)}</span>
            </div>
            ${article.summary ? `<div class="article-summary">${escapeHtml(stripHtml(article.summary))}</div>` : ""}
        </a>
    `).join("");
}

async function addToWatchlist() {
    if (!currentTicker) return;

    const addBtn = document.getElementById("add-btn");
    addBtn.disabled = true;
    addBtn.textContent = "Adding...";

    try {
        const response = await fetch("/api/watchlist/add", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ticker: currentTicker }),
        });
        const data = await response.json();

        showToast(data.message || `${currentTicker} added to watchlist`);
        addBtn.textContent = "Already Tracking";
        addBtn.style.opacity = "0.5";

        // Refresh watchlist
        loadWatchlist();
    } catch (err) {
        showToast("Error adding to watchlist", true);
        addBtn.disabled = false;
        addBtn.textContent = "+ Add to Watchlist";
        console.error(err);
    }
}

async function removeFromWatchlist(ticker) {
    try {
        const response = await fetch("/api/watchlist/remove", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ticker }),
        });
        const data = await response.json();

        showToast(data.message || `${ticker} removed`);
        loadWatchlist();

        // Update add button if currently viewing this ticker
        if (currentTicker === ticker) {
            const addBtn = document.getElementById("add-btn");
            addBtn.textContent = "+ Add to Watchlist";
            addBtn.disabled = false;
            addBtn.style.opacity = "1";
        }
    } catch (err) {
        showToast("Error removing from watchlist", true);
        console.error(err);
    }
}

async function loadWatchlist() {
    try {
        const response = await fetch("/api/watchlist");
        watchlistData = await response.json();

        const container = document.getElementById("watchlist-container");
        const emptyMsg = document.getElementById("empty-watchlist");
        const tickers = Object.keys(watchlistData);

        if (tickers.length === 0) {
            emptyMsg.style.display = "block";
            container.innerHTML = "";
            return;
        }

        emptyMsg.style.display = "none";
        container.innerHTML = tickers.map(ticker => {
            const data = watchlistData[ticker];
            const articles = data.articles || [];
            const newCount = data.new_count || 0;

            return `
                <div class="watchlist-card">
                    <div class="watchlist-card-header" onclick="toggleWatchlistCard('${ticker}')">
                        <div>
                            <span class="watchlist-ticker">${escapeHtml(ticker)}</span>
                            <span class="badge" style="margin-left: 10px;">${articles.length} articles</span>
                            ${newCount > 0 ? `<span class="new-badge">${newCount} new</span>` : ""}
                        </div>
                        <div class="watchlist-info">
                            <span class="watchlist-meta">Updated: ${escapeHtml(data.last_updated || "N/A")}</span>
                            <button class="remove-btn" onclick="event.stopPropagation(); removeFromWatchlist('${ticker}')">Remove</button>
                        </div>
                    </div>
                    <div class="watchlist-articles" id="watchlist-${ticker}" style="display:none;">
                        ${articles.slice(0, 10).map(article => `
                            <a href="${escapeHtml(article.link)}" target="_blank" rel="noopener" class="article-card">
                                <div class="article-title">${escapeHtml(article.title)}</div>
                                <div class="article-meta">
                                    <span class="article-source">${escapeHtml(article.source)}</span>
                                    <span>${escapeHtml(article.published)}</span>
                                </div>
                            </a>
                        `).join("")}
                    </div>
                </div>
            `;
        }).join("");
    } catch (err) {
        console.error("Error loading watchlist:", err);
    }
}

function toggleWatchlistCard(ticker) {
    const el = document.getElementById(`watchlist-${ticker}`);
    if (el) {
        el.style.display = el.style.display === "none" ? "block" : "none";
    }
}

function showToast(message, isError = false) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.className = isError ? "toast error show" : "toast show";
    setTimeout(() => {
        toast.className = "toast";
    }, 3000);
}

function escapeHtml(text) {
    if (!text) return "";
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}

function stripHtml(html) {
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || "";
}

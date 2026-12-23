
import { api, el } from '../api.js';

// ==========================================
// FINDIT - CAMPUS LOST AND FOUND
// Browse, Image Display, AI Semantic Search
// ==========================================

const icons = {
  'Accessories': '☂',
  'Water bottles': '◉',
  'IDs & cards': '▣',
  'Electronics': '♫',
  'Bags': '▤',
  'Clothing': '♧',
  'Books': '▥',
  'Other': '◇'
};

export async function mount(root, ctx) {

  // ==========================================
  // BROWSE INTERFACE
  // ==========================================

  root.innerHTML = `
    <div class="sectiontitle">
      <div>
        <h2>Explore Campus Items</h2>
        <p class="muted">
          Find lost belongings, report found items,
          and help reunite owners with their belongings.
        </p>
      </div>
    </div>

    <div class="panel">
      <form class="searchbar">
        <label class="sr" for="search">
          Describe the item
        </label>

        <input
          id="search"
          maxlength="200"
          placeholder="Try: black foldable umbrella"
          autocomplete="off"
          title="Do not enter personal or sensitive information"
        >

        <button class="primary" type="submit">
          Find similar items
        </button>

        <button
          id="clearSearch"
          class="quiet"
          type="button"
          disabled
        >
          Clear Search
        </button>
      </form>

      <p class="muted">
        Search text may be sent to the AI provider.
        Do not enter personal information.
      </p>
    </div>

    <div
      class="item-tabs"
      role="group"
      aria-label="Item categories"
    >
      <button
        data-tab="all"
        class="active"
        aria-pressed="true"
      >
        All Items
      </button>

      <button data-tab="lost" aria-pressed="false">
        Lost Items
      </button>

      <button data-tab="found" aria-pressed="false">
        Found Items
      </button>

      <button data-tab="returned" aria-pressed="false">
        Returned Items
      </button>
    </div>

    <div class="sectiontitle">
      <p
        id="resultlabel"
        class="muted"
        aria-live="polite"
      >
        Loading items...
      </p>
    </div>

    <div id="cards" class="cards"></div>
  `;

  // ==========================================
  // ELEMENT REFERENCES
  // ==========================================

  const list = root.querySelector('#cards');
  const label = root.querySelector('#resultlabel');
  const input = root.querySelector('#search');
  const clearButton = root.querySelector('#clearSearch');
  const searchForm = root.querySelector('form');

  const searchButton = searchForm.querySelector(
    'button[type="submit"]'
  );

  // ==========================================
  // APPLICATION STATE
  // ==========================================

  let items = [];
  let mine = new Set();
  let filter = 'all';
  let serial = 0;
  let loading = false;

  // ==========================================
  // HELPER FUNCTIONS
  // ==========================================

  function isReturned(item) {
    return (
      item.status === 'returned' ||
      Boolean(item.returned_at)
    );
  }

  function getImage(item) {
    const value = item.image_url || item.imageUrl || '';

    try {
      const url = new URL(value);

      return url.protocol === 'https:'
        ? url.href
        : '';

    } catch {
      return '';
    }
  }

  function formatDate(value) {
    if (!value) return 'Date unavailable';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return 'Date unavailable';
    }

    return date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function updateClearButton() {
    clearButton.disabled = !input.value.trim();
  }

  function updateTabs() {
    root.querySelectorAll('[data-tab]').forEach(button => {
      const active = button.dataset.tab === filter;

      button.classList.toggle('active', active);

      button.setAttribute(
        'aria-pressed',
        String(active)
      );
    });
  }

  // ==========================================
  // EMPTY STATE
  // ==========================================

  function showEmptyState() {
    let message = 'No items found.';

    if (input.value.trim()) {
      message =
        'No similar items found. Try different keywords.';

    } else if (filter === 'returned') {
      message =
        'No returned items have been recorded yet.';

    } else if (filter === 'lost') {
      message =
        'No lost items have been reported yet.';

    } else if (filter === 'found') {
      message =
        'No found items have been reported yet.';

    } else {
      message =
        'No items have been reported yet.';
    }

    list.replaceChildren(
      el('p', message, 'empty')
    );
  }

  // ==========================================
  // DISPLAY ITEM CARDS
  // ==========================================

  function draw(rows) {
    list.replaceChildren();

    if (!rows.length) {
      showEmptyState();
      return;
    }

    for (const item of rows) {
      const card = el('article', undefined, 'item');

      // ======================================
      // SUPABASE IMAGE DISPLAY
      // ======================================

      const imageBox = el(
        'div',
        undefined,
        'item-image'
      );

      const imageUrl = getImage(item);

      imageBox.style.position = 'relative';
      imageBox.style.width = '100%';

      if (imageUrl) {
        imageBox.style.minHeight = '180px';
        imageBox.style.height = 'auto';

        const image = document.createElement('img');

        image.alt = `Photo of ${item.title || 'campus item'}`;
        image.loading = 'lazy';
        image.decoding = 'async';

        Object.assign(image.style, {
          display: 'block',
          width: '100%',
          height: '200px',
          maxWidth: '100%',
          objectFit: 'contain',
          borderRadius: '10px',
          background: '#f3f6f4'
        });

        // Display placeholder if image fails.

        image.addEventListener('error', () => {
          image.remove();

          imageBox.append(
            el(
              'span',
              icons[item.category] || '◇',
              'image-placeholder'
            )
          );
        }, { once: true });

        imageBox.append(image);
        image.src = imageUrl;

      } else {
        imageBox.append(
          el(
            'span',
            icons[item.category] || '◇',
            'image-placeholder'
          )
        );
      }

      // ======================================
      // ITEM STATUS
      // ======================================

      const returnedItem = isReturned(item);

      const badge = el(
        'span',
        returnedItem
          ? 'RETURNED'
          : item.type === 'lost'
            ? 'LOST'
            : 'FOUND',
        'item-status'
      );

      imageBox.append(badge);
      card.append(imageBox);

      // ======================================
      // ITEM DETAILS
      // ======================================

      card.append(
        el('h3', item.title || 'Untitled item')
      );

      card.append(
        el(
          'p',
          item.description || 'No description provided.',
          'desc'
        )
      );

      card.append(
        el(
          'div',
          `${item.category || 'Other'} · ${item.location || 'Location unavailable'}`,
          'meta'
        )
      );

      card.append(
        el(
          'div',
          `Posted: ${formatDate(item.created_at)}`,
          'meta'
        )
      );

      // ======================================
      // RETURNED DATE
      // ======================================

      if (returnedItem) {
        card.append(
          el(
            'div',
            `Successfully returned: ${formatDate(item.returned_at)}`,
            'meta'
          )
        );
      }

      // ======================================
      // AI MATCH SCORE
      // ======================================

      if (Number.isFinite(item.similarity)) {
        const score = Math.max(
          0,
          Math.min(
            100,
            Math.round(item.similarity * 100)
          )
        );

        card.append(
          el(
            'span',
            `Match score: ${score}%`,
            'matchscore'
          )
        );
      }

      // ======================================
      // ACTION BUTTONS
      // ======================================

      const actions = el(
        'div',
        undefined,
        'itemactions'
      );

      // ======================================
      // VIEW CONTACT
      // ======================================

      if (!returnedItem) {
        const contact = el(
          'button',
          'View Contact',
          'quiet'
        );

        contact.type = 'button';

        contact.addEventListener('click', async () => {
          if (!ctx.user) {
            ctx.notice(
              'Sign in to view shared contact details.',
              true
            );

            return;
          }

          contact.disabled = true;

          try {
            const result = await api('contact', {
              params: {
                id: item.id
              }
            });

            card.querySelector('.contact')?.remove();

            card.append(
              el(
                'div',
                result.contact,
                'contact'
              )
            );

          } catch (error) {
            ctx.notice(error.message, true);

          } finally {
            contact.disabled = false;
          }
        });

        actions.append(contact);
      }

      // ======================================
      // MARK AS RETURNED
      // ======================================

      if (mine.has(item.id) && !returnedItem) {
        const returned = el(
          'button',
          'Mark as Returned',
          'quiet'
        );

        returned.type = 'button';

        returned.addEventListener('click', async () => {
          if (!confirm(
            'Confirm that this item has been successfully returned to its owner?'
          )) {
            return;
          }

          returned.disabled = true;

          try {
            await api('items', {
              method: 'PATCH',
              data: {
                id: item.id,
                status: 'returned'
              }
            });

            ctx.notice(
              'Item successfully marked as returned!'
            );

            await refresh();

          } catch (error) {
            ctx.notice(
              error.message ||
              'Unable to update item status. Please try again.',
              true
            );

            returned.disabled = false;
          }
        });

        actions.append(returned);
      }

      // ======================================
      // DELETE MY POST
      // ======================================

      if (mine.has(item.id)) {
        const del = el(
          'button',
          'Delete My Post',
          'quiet danger'
        );

        del.type = 'button';

        del.addEventListener('click', async () => {
          if (!confirm(
            'Permanently delete this post? This action cannot be undone.'
          )) {
            return;
          }

          del.disabled = true;

          try {
            await api('items', {
              method: 'DELETE',
              params: {
                id: item.id
              }
            });

            ctx.notice('Your post was deleted.');

            await refresh();

          } catch (error) {
            ctx.notice(error.message, true);
            del.disabled = false;
          }
        });

        actions.append(del);
      }

      card.append(actions);
      list.append(card);
    }
  }

  // ==========================================
  // FILTER ITEMS
  // ==========================================

  function filteredItems(rows) {
    return rows.filter(item => {
      const returnedItem = isReturned(item);

      if (filter === 'returned') {
        return returnedItem;
      }

      if (filter === 'lost') {
        return item.type === 'lost' && !returnedItem;
      }

      if (filter === 'found') {
        return item.type === 'found' && !returnedItem;
      }

      return true;
    });
  }

  // ==========================================
  // BROWSE ALL ITEMS
  // ==========================================

  function browse() {
    const rows = filteredItems(items);

    const filterName = {
      all: 'All items',
      lost: 'Lost items',
      found: 'Found items',
      returned: 'Returned items'
    };

    label.textContent =
      `${rows.length} ${rows.length === 1 ? 'item' : 'items'} · ` +
      `${filterName[filter]} · ` +
      `${navigator.onLine ? 'Latest posts' : 'Saved offline list'}`;

    draw(rows);
  }

  // ==========================================
  // LOAD ITEMS FROM API
  // ==========================================

  async function load() {
    const id = ++serial;

    loading = true;
    searchButton.disabled = true;

    label.textContent = 'Loading campus items...';

    try {
      const result = await api('items');

      if (id !== serial) return;

      items = Array.isArray(result.items)
        ? result.items
        : [];

      // Load ownership information.

      if (ctx.user && navigator.onLine) {
        try {
          const result = await api('mine');

          if (id !== serial) return;

          mine = new Set(result.ids || []);

        } catch {
          // Keep existing ownership information.
        }

      } else if (!ctx.user) {
        mine = new Set();
      }

      if (id === serial) {
        browse();
      }

    } catch (error) {
      if (id !== serial) return;

      label.textContent =
        'Unable to load campus items.';

      list.replaceChildren(
        el(
          'p',
          error.message ||
          'Please check your connection and try again.',
          'empty'
        )
      );

    } finally {
      loading = false;

      if (id === serial) {
        searchButton.disabled = false;
      }
    }
  }

  // ==========================================
  // REFRESH AFTER UPDATE OR DELETE
  // ==========================================

  async function refresh() {
    const query = input.value.trim();

    await load();

    if (query) {
      await search();
    }
  }

  // ==========================================
  // AI SEMANTIC SEARCH
  // ==========================================

   // ==========================================
  // OFFLINE KEYWORD SEARCH
  // ==========================================

  function offlineSearch(query) {
    const words = [...new Set(
      query.toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
    )];

    const rows = filteredItems(items)
      .map(item => {
        const status = isReturned(item)
          ? 'returned'
          : item.type || '';

        const text = [
          item.title,
          item.description,
          item.category,
          item.location,
          status
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        const matches = words.filter(word =>
          text.includes(word)
        ).length;

        return {
          ...item,
          similarity: undefined,
          keywordScore: matches / words.length
        };
      })
      .filter(item => item.keywordScore > 0)
      .sort((a, b) =>
        b.keywordScore - a.keywordScore
      );

    label.textContent =
      `${rows.length} matching ` +
      `${rows.length === 1 ? 'item' : 'items'} · ` +
      `Saved-list keyword search (AI unavailable)`;

    draw(rows);
  }

  // ==========================================
  // ONLINE AI AND OFFLINE SEARCH
  // ==========================================

  async function search() {
    if (loading) return;

    const query = input.value.trim();

    if (!query) {
      serial++;
      searchButton.disabled = false;
      return browse();
    }

    const id = ++serial;

    searchButton.disabled = true;

    try {

      // Search locally when offline.

      if (!navigator.onLine) {
        offlineSearch(query);
        return;
      }

      // Online AI semantic search.

      label.textContent =
        'Finding similar items...';

      list.replaceChildren(
        el(
          'p',
          'Searching for related campus items...',
          'empty'
        )
      );

      const type =
        filter === 'lost' || filter === 'found'
          ? filter
          : 'all';

      const result = await api('search', {
        params: {
          q: query,
          type
        }
      });

      if (id !== serial) return;

      const rows = filteredItems(
        Array.isArray(result.items)
          ? result.items
          : []
      );

      const mode =
        result.mode === 'semantic'
          ? 'AI semantic matching'
          : result.mode === 'demo-vector'
            ? 'Local demo concept vectors (not AI)'
            : 'Keyword fallback';

      label.textContent =
        `${rows.length} matching ` +
        `${rows.length === 1 ? 'item' : 'items'} · ${mode}`;

      draw(rows);

    } catch (error) {

      if (id !== serial) return;

      // Use saved items if the API fails.

      offlineSearch(query);

    } finally {

      if (id === serial) {
        searchButton.disabled = false;
        updateClearButton();
      }
    }
  }
  // ==========================================
  // SEARCH SUBMIT
  // ==========================================

  searchForm.addEventListener('submit', event => {
    event.preventDefault();
    search();
  });

  // ==========================================
  // CLEAR SEARCH
  // ==========================================

  clearButton.addEventListener('click', () => {
    input.value = '';

    if (loading) {
      updateClearButton();
      return;
    }

    serial++;

    searchButton.disabled = false;

    updateClearButton();

    browse();

    input.focus();
  });

  input.addEventListener(
    'input',
    updateClearButton
  );

  // ==========================================
  // ITEM FILTER EVENTS
  // ==========================================

  root.querySelectorAll('[data-tab]').forEach(button => {
    button.addEventListener('click', () => {
      filter = button.dataset.tab;

      updateTabs();

      if (loading) return;

      if (input.value.trim()) {
        search();

      } else {
        serial++;
        searchButton.disabled = false;

        browse();
      }
    });
  });

  // ==========================================
  // INITIAL LOAD
  // ==========================================

  updateTabs();

  updateClearButton();

  await load();
}

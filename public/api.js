
/* ==========================================
   FINDIT - CAMPUS LOST AND FOUND
   Frontend API Client
   ========================================== */

// ==========================================
// API ENDPOINT
// ==========================================

export const endpoint = (action, params = {}) => {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null) {
      query.set(key, String(value));
    }
  }

  query.set('action', action);

  return `/api/index?${query.toString()}`;
};

// ==========================================
// API REQUEST HANDLER
// ==========================================

export async function api(
  action,
  {
    method = 'GET',
    data,
    params = {}
  } = {}
) {
  method = method.toUpperCase();

  const options = {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      Accept: 'application/json'
    }
  };

  // Attach JSON request body.

  if (
    data !== undefined &&
    method !== 'GET' &&
    method !== 'HEAD'
  ) {
    options.headers['Content-Type'] =
      'application/json';

    options.body = JSON.stringify(data);
  }

  let response;

  // ========================================
  // NETWORK REQUEST
  // ========================================

  try {
    response = await fetch(
      endpoint(action, params),
      options
    );

  } catch (error) {
    throw Object.assign(
      new Error(
        navigator.onLine
          ? 'Unable to connect to the server. Please try again.'
          : 'You are currently offline.'
      ),
      {
        status: 0,
        cause: error
      }
    );
  }

  // ========================================
  // HANDLE EMPTY RESPONSES
  // ========================================

  if (response.status === 204) {
    return {};
  }

  // ========================================
  // PARSE JSON RESPONSE
  // ========================================

  let result;

  try {
    result = await response.json();

  } catch {
    throw Object.assign(
      new Error(
        response.status === 404
          ? 'API endpoint not found.'
          : 'Server returned an invalid response.'
      ),
      {
        status: response.status
      }
    );
  }

  // ========================================
  // HANDLE SERVER ERRORS
  // ========================================

  if (!response.ok) {
    throw Object.assign(
      new Error(
        result?.error ||
        result?.message ||
        `Request failed (${response.status}).`
      ),
      {
        status: response.status
      }
    );
  }

  // Preserve all API response fields,
  // including image_url and similarity.

  return result;
}

// ==========================================
// SAFE HTML ELEMENT CREATION
// ==========================================

export function el(tag, text, cls) {
  const node = document.createElement(tag);

  if (text !== undefined && text !== null) {
    node.textContent = String(text);
  }

  if (cls) {
    node.className = cls;
  }

  return node;
}

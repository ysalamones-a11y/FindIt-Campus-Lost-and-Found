
import { api } from '../api.js';

// ==================================================
// IMAGE CONFIGURATION
// ==================================================

const MAX_IMAGE_SIZE = 2 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp'
];

// ==================================================
// IMAGE VALIDATION
// ==================================================

function validateImage(file) {
  if (!file) {
    throw new Error('Please select an image.');
  }

  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error(
      'Please select a JPG, PNG, or WEBP image.'
    );
  }

  if (file.size === 0) {
    throw new Error('The selected image is empty.');
  }

  if (file.size > MAX_IMAGE_SIZE) {
    throw new Error(
      'Image must not exceed 2 MB.'
    );
  }
}

// ==================================================
// CONVERT IMAGE TO BASE64
// ==================================================

function imageToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Invalid image data.'));
        return;
      }

      resolve(reader.result);
    };

    reader.onerror = () => {
      reject(
        new Error('Unable to read the selected image.')
      );
    };

    reader.onabort = () => {
      reject(new Error('Image reading was cancelled.'));
    };

    reader.readAsDataURL(file);
  });
}

// ==================================================
// FORMAT FILE SIZE
// ==================================================

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ==================================================
// MOUNT POST MODULE
// ==================================================

export async function mount(root, ctx) {
  root.innerHTML = `
    <div class="sectiontitle">
      <div>
        <h2>Report an Item</h2>
        <p class="muted">
          Upload a photo and provide details about
          the lost or found belonging.
        </p>
      </div>
    </div>

    <div class="panel">

      <p
        id="postauth"
        class="notice"
        role="status"
        hidden
      ></p>

      <form class="formgrid">

        <label class="field">
          Report type

          <select name="type" required>
            <option value="lost">
              I lost an item
            </option>

            <option value="found">
              I found an item
            </option>
          </select>
        </label>

        <label class="field">
          Category

          <select name="category" required>
            <option>Accessories</option>
            <option>Water bottles</option>
            <option>IDs &amp; cards</option>
            <option>Electronics</option>
            <option>Bags</option>
            <option>Clothing</option>
            <option>Books</option>
            <option>Other</option>
          </select>
        </label>

        <label class="field full">
          Item title

          <input
            name="title"
            required
            maxlength="100"
            placeholder="e.g. Black folding umbrella"
          >
        </label>

        <label class="field full">
          Upload item photo (optional)

          <input
            type="file"
            name="image"
            id="itemImage"
            accept="image/jpeg,image/png,image/webp"
          >

          <span class="muted">
            Upload a clear photo of the lost or found
            belonging. JPG, PNG or WEBP.
            Maximum 2 MB.
          </span>

          <span class="muted">
            Do not upload photos containing passwords,
            ID numbers, or sensitive personal information.
          </span>
        </label>

        <div
          class="field full"
          id="imagePreviewContainer"
          hidden
          style="display:none;"
        >
          <p>
            <strong>Image Preview</strong>
          </p>

          <img
            id="imagePreview"
            alt="Selected item preview"
            style="
              display:block;
              width:100%;
              max-width:320px;
              max-height:250px;
              object-fit:contain;
              border-radius:12px;
              border:1px solid #ddd;
              background:#f5f5f5;
            "
          >

          <p
            id="imageInfo"
            class="muted"
            style="overflow-wrap:anywhere;"
          ></p>

          <button
            type="button"
            id="removeImage"
            class="secondary"
          >
            Remove image
          </button>
        </div>

        <label class="field full">
          Campus location

          <input
            name="location"
            required
            maxlength="120"
            placeholder="e.g. Library lobby"
          >
        </label>

        <label class="field full">
          Description

          <textarea
            name="description"
            required
            maxlength="700"
            placeholder="Color, size, distinguishing features. Do not include names, ID numbers, or other personal information."
          ></textarea>
        </label>

        <label class="field full">
          Contact details

          <input
            name="contact"
            required
            maxlength="120"
            placeholder="e.g. campus lost-and-found desk or email"
          >
        </label>

        <label class="consent full">

          <input
            type="checkbox"
            name="consent"
            required
          >

          <span>
            I consent to sharing the contact details
            above with signed-in campus board users.
            Item details and uploaded photos are
            publicly visible. Do not include sensitive
            or identifying information.
          </span>

        </label>

        <div class="formfooter full">

          <button
            class="primary"
            type="submit"
          >
            Publish item
          </button>

          <span class="muted">
            Text-only offline posts will be queued
            on this device. Photo uploads require
            an internet connection.
          </span>

          <p
            id="uploadStatus"
            class="muted"
            role="status"
            aria-live="polite"
          ></p>

        </div>

      </form>

    </div>
  `;

  // ==================================================
  // DOM ELEMENTS
  // ==================================================

  const form = root.querySelector('form');

  const note = root.querySelector('#postauth');

  const button = form.querySelector(
    'button[type="submit"]'
  );

  const imageInput = root.querySelector('#itemImage');

  const preview = root.querySelector('#imagePreview');

  const previewContainer = root.querySelector(
    '#imagePreviewContainer'
  );

  const imageInfo = root.querySelector('#imageInfo');

  const removeImage = root.querySelector('#removeImage');

  const uploadStatus = root.querySelector(
    '#uploadStatus'
  );

  let selectedImage = null;
  let submitting = false;
  let imageSelection = 0;
  let imageLoading = false;

  // Reuse the ID when retrying an unchanged submission.
  let pendingId = null;
  let pendingFingerprint = null;

  // ==================================================
  // AUTHENTICATION CHECK
  // ==================================================

  if (!ctx.user) {
    note.hidden = false;

    note.textContent =
      'Sign in before posting. Use the sign-in button above.';

    button.disabled = true;

    imageInput.disabled = true;

    return;
  }

  // ==================================================
  // RESET IMAGE
  // ==================================================

  function clearImage() {
    imageSelection++;
    imageLoading = false;

    selectedImage = null;

    imageInput.value = '';

    preview.removeAttribute('src');

    previewContainer.hidden = true;

    previewContainer.style.display = 'none';

    imageInfo.textContent = '';
  }

  // ==================================================
  // RESET FORM
  // ==================================================

  function resetForm() {
    form.reset();

    clearImage();

    pendingId = null;
    pendingFingerprint = null;

    uploadStatus.textContent = '';
  }

  // ==================================================
  // SUBMISSION STATE
  // ==================================================

  function setSubmitting(active) {
    submitting = active;

    button.disabled = active || imageLoading;

    button.textContent = active
      ? 'Publishing...'
      : 'Publish item';

    imageInput.disabled = active;

    removeImage.disabled = active;

    form.setAttribute(
      'aria-busy',
      String(active)
    );
  }

  // ==================================================
  // IMAGE SELECTION AND PREVIEW
  // ==================================================

  imageInput.addEventListener('change', async () => {
    if (submitting) return;

    const file = imageInput.files?.[0];

    const currentSelection = ++imageSelection;

    selectedImage = null;

    preview.removeAttribute('src');

    previewContainer.hidden = true;

    previewContainer.style.display = 'none';

    imageInfo.textContent = '';

    imageLoading = false;

    button.disabled = false;

    if (!file) return;

    try {
      validateImage(file);

      imageLoading = true;

      button.disabled = true;

      uploadStatus.textContent =
        'Preparing image preview...';

      const base64 = await imageToBase64(file);

      // Ignore an old read if another image was selected.
      if (currentSelection !== imageSelection) {
        return;
      }

      selectedImage = {
        name: file.name,
        type: file.type,
        size: file.size,
        base64
      };

      preview.src = base64;

      previewContainer.hidden = false;

      previewContainer.style.display = '';

      imageInfo.textContent =
        `${file.name} — ${formatFileSize(file.size)}`;

      uploadStatus.textContent =
        'Image ready to upload.';

    } catch (error) {
      if (currentSelection !== imageSelection) {
        return;
      }

      clearImage();

      button.disabled = false;

      uploadStatus.textContent = '';

      ctx.notice(
        error.message || 'Unable to prepare image.',
        true
      );

    } finally {
      if (currentSelection === imageSelection) {
        imageLoading = false;

        button.disabled = submitting;
      }
    }
  });

  // ==================================================
  // HANDLE INVALID IMAGE PREVIEW
  // ==================================================

  preview.addEventListener('error', () => {
    if (!selectedImage) return;

    clearImage();

    button.disabled = submitting;

    uploadStatus.textContent = '';

    ctx.notice(
      'The selected image could not be displayed. Please choose another image.',
      true
    );
  });

  // ==================================================
  // REMOVE IMAGE
  // ==================================================

  removeImage.addEventListener('click', () => {
    if (submitting) return;

    clearImage();

    button.disabled = false;

    uploadStatus.textContent = 'Image removed.';
  });

  // ==================================================
  // FORM SUBMISSION
  // ==================================================

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    if (submitting || imageLoading) return;

    if (!form.reportValidity()) return;

    if (!ctx.user) {
      ctx.notice(
        'Please sign in before posting.',
        true
      );

      return;
    }

    const formData = new FormData(form);

    // Construct only the fields expected by the API.
    const item = {
      owner_id: ctx.user.id,

      type: String(
        formData.get('type') || ''
      ),

      category: String(
        formData.get('category') || ''
      ),

      title: String(
        formData.get('title') || ''
      ).trim(),

      location: String(
        formData.get('location') || ''
      ).trim(),

      description: String(
        formData.get('description') || ''
      ).trim(),

      contact: String(
        formData.get('contact') || ''
      ).trim(),

      consent: formData.get('consent') === 'on'
    };

    // ==================================================
    // VALIDATE REQUIRED FIELDS
    // ==================================================

    if (
      !item.title ||
      !item.location ||
      !item.description ||
      !item.contact
    ) {
      ctx.notice(
        'Please complete all required fields.',
        true
      );

      return;
    }

    if (!item.consent) {
      ctx.notice(
        'Please confirm your consent before publishing.',
        true
      );

      return;
    }

    const hasImage = Boolean(selectedImage);

    // ==================================================
    // ATTACH IMAGE DATA FOR THE BACKEND
    // ==================================================

    if (hasImage) {
      item.image_base64 = selectedImage.base64;

      item.image_type = selectedImage.type;
    }

    // Preserve the item ID for an unchanged retry.
    const fingerprint = JSON.stringify(item);

    if (
      !pendingId ||
      pendingFingerprint !== fingerprint
    ) {
      pendingId = crypto.randomUUID();

      pendingFingerprint = fingerprint;
    }

    item.id = pendingId;

    setSubmitting(true);

    try {
      // ==================================================
      // OFFLINE HANDLING
      // ==================================================

      if (!navigator.onLine) {
        if (hasImage) {
          ctx.notice(
            'Photo uploads require an internet connection. Reconnect and try again.',
            true
          );

          return;
        }

        await ctx.enqueue(item);

        resetForm();

        ctx.notice(
          'Saved on this device. It will sync when the connection is available.'
        );

        return;
      }

      // ==================================================
      // PUBLISH ITEM
      // ==================================================

      uploadStatus.textContent = hasImage
        ? 'Uploading image and publishing item...'
        : 'Publishing item...';

      await api('items', {
        method: 'POST',
        data: item
      });

      // ==================================================
      // SUCCESS
      // ==================================================

      resetForm();

      ctx.notice(
        'Item published successfully.'
      );

      location.hash = 'browse';

    } catch (error) {
      console.error(
        'FindIt item submission failed:',
        error
      );

      // ==================================================
      // IMAGE UPLOAD ERROR
      // ==================================================

      if (hasImage) {
        ctx.notice(
          error.message ||
          'Unable to upload the image. Please try again.',
          true
        );

        uploadStatus.textContent =
          'Publishing failed. Your form has been preserved.';

        return;
      }

      // ==================================================
      // QUEUE TEXT-ONLY POSTS ON NETWORK FAILURE
      // ==================================================

      const networkFailure =
        !error.status &&
        error instanceof TypeError;

      if (networkFailure) {
        try {
          await ctx.enqueue(item);

          resetForm();

          ctx.notice(
            'Saved on this device. It will sync when the connection is available.'
          );

        } catch (queueError) {
          ctx.notice(
            queueError.message ||
            'Unable to save the offline post.',
            true
          );
        }

      } else {
        ctx.notice(
          error.message ||
          'Unable to publish the item. Please try again.',
          true
        );
      }

    } finally {
      setSubmitting(false);

      uploadStatus.textContent = '';
    }
  });
}

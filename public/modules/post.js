
import { api } from '../api.js';

export async function mount(root, ctx) {
  root.innerHTML = `
    <div class="sectiontitle">
      <div>
        <h2>Report an Item</h2>
        <p class="muted">Upload a photo and provide details about the lost or found belonging.</p>
      </div>
    </div>

    <div class="panel">
      <p id="postauth" class="notice" hidden></p>

      <form class="formgrid">

        <label class="field">
          Report type
          <select name="type" required>
            <option value="lost">I lost an item</option>
            <option value="found">I found an item</option>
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
          <input name="title" required maxlength="100"
            placeholder="e.g. Black folding umbrella">
        </label>

        <label class="field full">
          Upload item photo
          <input
            type="file"
            name="image"
            id="itemImage"
            accept="image/jpeg,image/png,image/webp"
          >
          <span class="muted">
            Upload a clear photo of the lost or found belonging.
            JPG, PNG or WEBP. Maximum 5 MB.
          </span>
        </label>

        <div class="field full" id="imagePreviewContainer" hidden>
          <p><strong>Image Preview</strong></p>
          <img
            id="imagePreview"
            alt="Selected item preview"
            style="width:100%;max-width:320px;max-height:250px;object-fit:contain;border-radius:12px;border:1px solid #ddd;"
          >
          <button type="button" id="removeImage" class="secondary">
            Remove image
          </button>
        </div>

        <label class="field full">
          Campus location
          <input name="location" required maxlength="120"
            placeholder="e.g. Library lobby">
        </label>

        <label class="field full">
          Description
          <textarea name="description" required maxlength="700"
            placeholder="Color, size, distinguishing features… Do not include names, ID numbers, or other personal information."></textarea>
        </label>

        <label class="field full">
          Contact details
          <input name="contact" required maxlength="120"
            placeholder="e.g. campus lost-and-found desk or email">
        </label>

        <label class="consent full">
          <input type="checkbox" name="consent" required>
          <span>
            I consent to sharing the contact details above with signed-in
            campus board users. Item details are publicly visible.
            Do not include sensitive or identifying information.
          </span>
        </label>

        <div class="formfooter full">
          <button class="primary" type="submit">
            Publish item
          </button>
          <span class="muted">
            Offline posts will be queued on this device.
          </span>
        </div>

      </form>
    </div>
  `;

  const form = root.querySelector('form');
  const note = root.querySelector('#postauth');
  const button = form.querySelector('button[type="submit"]');
  const imageInput = root.querySelector('#itemImage');
  const preview = root.querySelector('#imagePreview');
  const previewContainer = root.querySelector('#imagePreviewContainer');
  const removeImage = root.querySelector('#removeImage');

  let selectedImage = null;
  let previewUrl = null;

  if (!ctx.user) {
    note.hidden = false;
    note.textContent =
      'Sign in before posting. Use the sign-in button above.';
    button.disabled = true;
    return;
  }

  imageInput.addEventListener('change', () => {
    const file = imageInput.files[0];

    if (!file) return;

    const allowedTypes = [
      'image/jpeg',
      'image/png',
      'image/webp'
    ];

    if (!allowedTypes.includes(file.type)) {
      imageInput.value = '';
      ctx.notice('Please select a JPG, PNG, or WEBP image.', true);
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      imageInput.value = '';
      ctx.notice('Image must not exceed 5 MB.', true);
      return;
    }

    selectedImage = file;

    if (previewUrl) URL.revokeObjectURL(previewUrl);

    previewUrl = URL.createObjectURL(file);
    preview.src = previewUrl;
    previewContainer.hidden = false;
  });

  removeImage.addEventListener('click', () => {
    selectedImage = null;
    imageInput.value = '';
    preview.src = '';
    previewContainer.hidden = true;

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    button.disabled = true;
    button.textContent = 'Publishing...';

    const f = new FormData(form);

    const item = {
      ...Object.fromEntries(f),
      id: crypto.randomUUID(),
      owner_id: ctx.user.id,
      consent: f.get('consent') === 'on'
    };

    // Keep the actual file separate from the JSON item.
    delete item.image;

    try {
      if (!navigator.onLine) {
        throw new TypeError('Offline');
      }

      // Image upload must be implemented in the API first.
      // Do not publish an image URL until storage succeeds.
      if (selectedImage) {
        throw new Error(
          'Image storage is not configured yet. Please wait for the Supabase Storage update.'
        );
      }

      await api('items', {
        method: 'POST',
        data: item
      });

      form.reset();
      selectedImage = null;
      previewContainer.hidden = true;

      ctx.notice('Item published successfully.');
      location.hash = 'browse';

    } catch (err) {

      if (
        err.message.includes('Image storage is not configured')
      ) {
        ctx.notice(err.message, true);

      } else if (!err.status || err.status >= 500) {

        try {
          if (selectedImage) {
            throw new Error(
              'Image posts cannot be queued until offline image storage is implemented.'
            );
          }

          await ctx.enqueue(item);

          form.reset();
          ctx.notice(
            'Saved on this device. It will sync when the connection is available.'
          );

        } catch (queueError) {
          ctx.notice(queueError.message, true);
        }

      } else {
        ctx.notice(err.message, true);
      }

    } finally {
      button.disabled = false;
      button.textContent = 'Publish item';
    }
  });
}

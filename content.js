console.log('📸 Content script ready for lazy image loading');

// ============================================
// MESSAGE HANDLER
// ============================================
chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {

    if (request.action === 'prepareForCapture') {
        console.log('🖼️ Preparing page for capture...');
        prepareForCapture()
            .then(function(result) {
                sendResponse({ success: true, result: result });
            })
            .catch(function(error) {
                sendResponse({ success: false, error: error.message });
            });
        return true; // async response
    }

    if (request.action === 'restoreAfterCapture') {
        restoreAfterCapture();
        sendResponse({ success: true });
        return true;
    }
});

// ============================================
// PREPARE FOR CAPTURE
// (লেজি ইমেজ লোড + স্ক্রল করে সব রেন্ডার করানো)
// ============================================
async function prepareForCapture() {
    console.log('🖼️ Step 1: Force loading all images...');

    // 1. সব img-এর loading="lazy" সরান
    var imgs = document.querySelectorAll('img');
    var promises = [];

    for (var i = 0; i < imgs.length; i++) {
        var img = imgs[i];

        if (img.loading === 'lazy') {
            img.loading = 'eager';
        }
        if (img.decoding === 'async') {
            img.decoding = 'sync';
        }

        if (img.complete && img.naturalWidth > 0) continue;

        var src = img.src;
        if (src && !src.startsWith('data:')) {
            img.src = '';
            img.src = src;
        }

        promises.push(new Promise(function(resolve) {
            var done = false;
            var finish = function() {
                if (done) return;
                done = true;
                resolve();
            };
            img.addEventListener('load', finish, { once: true });
            img.addEventListener('error', finish, { once: true });
            setTimeout(finish, 5000); // ✅ 5 second timeout
        }));
    }

    await Promise.all(promises);
    console.log('✅ All images forced to load');

    // 2. Pre-scroll entire page
    console.log('📜 Step 2: Pre-scrolling page...');

    var originalScrollY = window.scrollY;
    var scrollHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight
    );
    var viewportHeight = window.innerHeight;
    var steps = Math.ceil(scrollHeight / viewportHeight);

    // Disable smooth scroll
    var htmlBehavior = document.documentElement.style.scrollBehavior;
    var bodyBehavior = document.body.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = 'auto';
    document.body.style.scrollBehavior = 'auto';

    // ✅ Scroll with longer wait at each step
    for (var s = 0; s <= steps; s++) {
        var targetY = s * viewportHeight;
        window.scrollTo(0, targetY);
        await new Promise(function(r) { setTimeout(r, 400); }); // ✅ 200 → 400
    }

    // Scroll to bottom then back to top
    window.scrollTo(0, scrollHeight);
    await new Promise(function(r) { setTimeout(r, 1000); });

    window.scrollTo(0, 0);
    await new Promise(function(r) { setTimeout(r, 800); });

    // Restore scroll behavior
    document.documentElement.style.scrollBehavior = htmlBehavior;
    document.body.style.scrollBehavior = bodyBehavior;

    // 3. Scroll back to original position
    window.scrollTo(0, originalScrollY);
    await new Promise(function(r) { setTimeout(r, 300); });

    // ✅ 4. Final wait — 2 second
    await new Promise(function(r) { setTimeout(r, 2000); });

    // ✅ 5. Check if any images still loading
    var remaining = 0;
    document.querySelectorAll('img').forEach(function(img) {
        if (!img.complete || img.naturalWidth === 0) remaining++;
    });

    if (remaining > 0) {
        console.log('⚠️ Still loading:', remaining, 'images — waiting extra...');
        await new Promise(function(r) { setTimeout(r, 2000); });

        // Recheck
        remaining = 0;
        document.querySelectorAll('img').forEach(function(img) {
            if (!img.complete || img.naturalWidth === 0) remaining++;
        });
    }

    console.log('✅ Page preparation complete');
    console.log('📊 Total images:', imgs.length, '| Remaining unloaded:', remaining);

    return {
        totalImages: imgs.length,
        remainingUnloaded: remaining,
        scrollHeight: scrollHeight
    };
}

// ============================================
// RESTORE AFTER CAPTURE
// ============================================
function restoreAfterCapture() {
    console.log('🔄 Restoring page state...');
    window.scrollTo(0, 0);
}
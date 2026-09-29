console.log('📹 Offscreen document loaded');

var recorders = {};

// ============================================
// MESSAGE LISTENER
// ============================================
chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
    console.log('📨 Offscreen received:', message.type);

    // ---------- START RECORDING ----------
    if (message.type === 'start-recording') {
        startRecording(message.streamId, message.tabId)
            .then(function() { sendResponse({ success: true }); })
            .catch(function(error) { sendResponse({ success: false, error: error.message }); });
        return true;
    }

    // ---------- STOP RECORDING ----------
    if (message.type === 'stop-recording') {
        try {
            stopRecording(message.tabId);
            sendResponse({ success: true });
        } catch (error) {
            sendResponse({ success: false, error: error.message });
        }
        return true;
    }

    // ---------- GENERATE PDF ----------
    if (message.type === 'generate-pdf') {
        generatePDF(message.pngBase64, message.width, message.height)
            .then(function(pdfBase64) {
                sendResponse({ success: true, pdfBase64: pdfBase64 });
            })
            .catch(function(error) {
                console.error('❌ PDF generation error:', error);
                sendResponse({ success: false, error: error.message });
            });
        return true;
    }
});

// ============================================
// RECORDING
// ============================================
async function startRecording(streamId, tabId) {
    console.log('🎥 Starting recording for tab:', tabId);

    if (recorders[tabId]) {
        throw new Error('Already recording on this tab');
    }

    var mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
            mandatory: {
                chromeMediaSource: 'tab',
                chromeMediaSourceId: streamId
            }
        },
        video: {
            mandatory: {
                chromeMediaSource: 'tab',
                chromeMediaSourceId: streamId,
                minFrameRate: 30,
                maxFrameRate: 60
            }
        }
    });

    console.log('✅ Media stream obtained for tab:', tabId);

    var mediaRecorder = new MediaRecorder(mediaStream, {
        mimeType: 'video/webm;codecs=vp9,opus',
        videoBitsPerSecond: 2500000,
        audioBitsPerSecond: 128000
    });

    var chunks = [];

    mediaRecorder.ondataavailable = function(event) {
        if (event.data && event.data.size > 0) chunks.push(event.data);
    };

    mediaRecorder.onstop = function() {
        console.log('⏹️ Recording stopped for tab:', tabId);

        if (chunks.length === 0) {
            delete recorders[tabId];
            return;
        }

        var blob = new Blob(chunks, { type: 'video/webm' });
        var url = URL.createObjectURL(blob);

        console.log('📊 Recording size:', blob.size, 'bytes');

        chrome.runtime.sendMessage({
            type: 'download-recording',
            data: url,
            tabId: tabId
        }, function(response) {
            if (chrome.runtime.lastError) {
                console.log('⚠️ Download response error:', chrome.runtime.lastError.message);
            }
        });

        mediaStream.getTracks().forEach(function(t) { t.stop(); });
        delete recorders[tabId];
    };

    mediaRecorder.start(1000);

    recorders[tabId] = {
        mediaRecorder: mediaRecorder,
        chunks: chunks,
        stream: mediaStream
    };

    console.log('✅ Recording started for tab:', tabId);
    return true;
}

function stopRecording(tabId) {
    var rec = recorders[tabId];
    if (rec && rec.mediaRecorder && rec.mediaRecorder.state === 'recording') {
        rec.mediaRecorder.stop();
        console.log('⏹️ Stopped recording for tab:', tabId);
    } else {
        console.log('⚠️ No active recording for tab:', tabId);
    }
}

// ============================================
// PDF GENERATION
// ============================================
async function generatePDF(pngBase64, width, height) {
    console.log('📄 Generating PDF from PNG...');

    var dataUrl = 'data:image/png;base64,' + pngBase64;

    var img = await new Promise(function(resolve, reject) {
        var i = new Image();
        i.onload = function() { resolve(i); };
        i.onerror = function() { reject(new Error('PNG image decode failed')); };
        i.src = dataUrl;
    });

    console.log('🖼️ Image loaded:', img.width, 'x', img.height);

    var canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    var jpegDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    var jpegBase64 = jpegDataUrl.split(',')[1];

    console.log('📦 JPEG size:', jpegBase64.length, 'chars');

    var pdfWidth = 595.276;
    var pdfHeight = (height / width) * pdfWidth;

    var chunks = [];

    chunks.push('%PDF-1.4\n');
    chunks.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    chunks.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
    chunks.push('3 0 obj\n<< /Type /Page\n/Parent 2 0 R\n/MediaBox [0 0 ' +
        pdfWidth.toFixed(2) + ' ' + pdfHeight.toFixed(2) + ']\n' +
        '/Contents 4 0 R\n/Resources << /XObject << /Img1 5 0 R >> >>\n>>\nendobj\n');

    var streamContent = 'q\n' + pdfWidth.toFixed(2) + ' 0 0 ' +
        pdfHeight.toFixed(2) + ' 0 0 cm\n/Img1 Do\nQ\n';
    chunks.push('4 0 obj\n<< /Length ' + streamContent.length +
        ' >>\nstream\n' + streamContent + 'endstream\nendobj\n');

    chunks.push('5 0 obj\n<< /Type /XObject\n/Subtype /Image\n' +
        '/Width ' + Math.round(img.width) + '\n/Height ' + Math.round(img.height) + '\n' +
        '/ColorSpace /DeviceRGB\n/BitsPerComponent 8\n/Filter /DCTDecode\n' +
        '/Length ' + jpegBase64.length + '\n>>\nstream\n' +
        jpegBase64 + '\nendstream\nendobj\n');

    chunks = chunks.concat([
        'xref\n', '0 6\n',
        '0000000000 65535 f \n',
        '0000000010 00000 n \n',
        '0000000057 00000 n \n',
        '0000000115 00000 n \n',
        '0000000230 00000 n \n',
        '0000000340 00000 n \n'
    ]);

    chunks.push('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n500\n%%EOF\n');

    var binary = chunks.join('');
    var pdfBase64 = btoa(binary);

    console.log('✅ PDF generated, base64 length:', pdfBase64.length);
    return pdfBase64;
}

// ============================================
// CLEANUP
// ============================================
window.addEventListener('beforeunload', function() {
    Object.keys(recorders).forEach(function(tabId) {
        var rec = recorders[tabId];
        if (rec && rec.stream) {
            rec.stream.getTracks().forEach(function(t) { t.stop(); });
        }
    });
    recorders = {};
});

console.log('✅ Offscreen document ready!');
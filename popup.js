document.addEventListener('DOMContentLoaded', function() {
    console.log('🟢 Popup loaded!');

    var statusDiv = document.getElementById('status');
    var timerDisplay = document.getElementById('timerDisplay');
    var startRecordBtn = document.getElementById('startRecord');
    var stopRecordBtn = document.getElementById('stopRecord');
    var captureImageBtn = document.getElementById('captureImage');
    var capturePDFBtn = document.getElementById('capturePDF');
    var isRecording = false;
    var timerInterval = null;
    var countdownValue = 3;

    console.log('🔍 Elements:', {
        status: !!statusDiv,
        timer: !!timerDisplay,
        start: !!startRecordBtn,
        stop: !!stopRecordBtn,
        img: !!captureImageBtn,
        pdf: !!capturePDFBtn
    });

    // ============================================
    // STATUS & TIMER HELPERS
    // ============================================
    function showStatus(message, type) {
        if (statusDiv) {
            statusDiv.textContent = message;
            statusDiv.className = 'status show';
            if (type === 'success') statusDiv.className = 'status show success';
            else if (type === 'error') statusDiv.className = 'status show error';
            else if (type === 'recording') statusDiv.className = 'status show recording';
            else if (type === 'timer') statusDiv.className = 'status show timer';

            if (type !== 'error' && type !== 'recording' && type !== 'timer') {
                setTimeout(function() {
                    statusDiv.className = 'status';
                }, 5000);
            }
        }
        console.log('📢 Status:', message);
    }

    function showTimer(count) {
        if (!timerDisplay) return;
        timerDisplay.textContent = count;
        timerDisplay.className = 'show';
        showStatus('⏱️ Recording starts in ' + count + ' seconds...', 'timer');
    }

    function hideTimer() {
        if (!timerDisplay) return;
        timerDisplay.className = '';
        timerDisplay.textContent = '3';
    }

    // ============================================
    // CAPTURE FULL PAGE — via chrome.debugger
    // ============================================
    function captureFullPage(format) {
        console.log('🎯 captureFullPage called with format:', format);
        showStatus('⏳ Capturing full page...', '');

        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (!tabs || tabs.length === 0) {
                showStatus('❌ No active tab found', 'error');
                return;
            }

            var tab = tabs[0];
            console.log('🎯 Tab ID:', tab.id, 'URL:', tab.url);

            if (!tab.url || tab.url.startsWith('chrome://') ||
                tab.url.startsWith('edge://') || tab.url.startsWith('about:')) {
                showStatus('❌ Cannot capture this page', 'error');
                return;
            }

            console.log('📤 Sending captureFullPageDebugger message...');

            chrome.runtime.sendMessage({
                action: 'captureFullPageDebugger',
                tabId: tab.id,
                format: format
            }, function(response) {
                console.log('📨 Response from background:', response);

                if (chrome.runtime.lastError) {
                    console.error('❌ lastError:', chrome.runtime.lastError);
                    showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                    return;
                }

                if (response && response.success) {
                    showStatus('✅ ' + response.message, 'success');
                } else {
                    var errorMsg = response && response.error ? response.error : 'Unknown error';
                    console.error('❌ Capture failed:', errorMsg);
                    showStatus('❌ ' + errorMsg, 'error');
                }
            });
        });
    }

    // ============================================
    // RECORDING — COUNTDOWN + START
    // ============================================
    function startRecordingWithTimer() {
        if (!startRecordBtn) return;

        startRecordBtn.disabled = true;
        startRecordBtn.textContent = '⏳ Wait...';

        countdownValue = 3;
        showTimer(countdownValue);

        if (timerInterval) clearInterval(timerInterval);

        timerInterval = setInterval(function() {
            countdownValue--;

            if (countdownValue > 0) {
                showTimer(countdownValue);
                playBeep();
            } else {
                clearInterval(timerInterval);
                timerInterval = null;
                hideTimer();
                startRecordBtn.disabled = false;
                startRecordBtn.textContent = '🎥 Start Screen Recording';
                startRecording();
            }
        }, 1000);
    }

    function playBeep() {
        try {
            var audioContext = new(window.AudioContext || window.webkitAudioContext)();
            var oscillator = audioContext.createOscillator();
            var gainNode = audioContext.createGain();
            oscillator.connect(gainNode);
            gainNode.connect(audioContext.destination);
            oscillator.frequency.value = 800;
            oscillator.type = 'sine';
            gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.1);
            oscillator.start(audioContext.currentTime);
            oscillator.stop(audioContext.currentTime + 0.1);
        } catch (e) {}
    }

    function startRecording() {
        console.log('🎥 Starting recording...');
        showStatus('⏳ Starting recording...', '');

        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (!tabs || tabs.length === 0) {
                showStatus('❌ No active tab found', 'error');
                return;
            }

            var tab = tabs[0];

            chrome.runtime.sendMessage({
                action: 'startRecording',
                tabId: tab.id
            }, function(response) {
                if (chrome.runtime.lastError) {
                    showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                    return;
                }

                if (response && response.success) {
                    isRecording = true;
                    if (startRecordBtn) startRecordBtn.style.display = 'none';
                    if (stopRecordBtn) stopRecordBtn.style.display = 'block';
                    showStatus('🔴 Recording in progress...', 'recording');
                    console.log('✅ Recording started');
                } else {
                    var errorMsg = response && response.error ? response.error : 'Failed to start';
                    showStatus('❌ ' + errorMsg, 'error');
                }
            });
        });
    }

    function stopRecording() {
        console.log('⏹️ Stopping recording...');
        showStatus('⏳ Stopping recording...', '');

        if (timerInterval) {
            clearInterval(timerInterval);
            timerInterval = null;
            hideTimer();
            if (startRecordBtn) {
                startRecordBtn.disabled = false;
                startRecordBtn.textContent = '🎥 Start Screen Recording';
            }
        }

        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (!tabs || !tabs[0]) {
                showStatus('❌ No active tab found', 'error');
                return;
            }

            chrome.runtime.sendMessage({
                action: 'stopRecording',
                tabId: tabs[0].id
            }, function(response) {
                if (chrome.runtime.lastError) {
                    showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                    return;
                }

                isRecording = false;
                if (startRecordBtn) {
                    startRecordBtn.style.display = 'block';
                    startRecordBtn.classList.remove('active');
                }
                if (stopRecordBtn) stopRecordBtn.style.display = 'none';

                showStatus('✅ Recording stopped', 'success');
                console.log('✅ Recording stopped');
            });
        });
    }

    // ============================================
    // EVENT LISTENERS
    // ============================================
    if (captureImageBtn) {
        captureImageBtn.addEventListener('click', function() {
            if (isRecording) {
                showStatus('⚠️ Please stop recording first', 'error');
                return;
            }
            captureFullPage('image');
        });
    }

    if (capturePDFBtn) {
        capturePDFBtn.addEventListener('click', function() {
            if (isRecording) {
                showStatus('⚠️ Please stop recording first', 'error');
                return;
            }
            captureFullPage('pdf');
        });
    }

    if (startRecordBtn) {
        startRecordBtn.addEventListener('click', function() {
            if (isRecording) {
                showStatus('⚠️ Already recording!', 'error');
                return;
            }
            startRecordingWithTimer();
        });
    }

    if (stopRecordBtn) {
        stopRecordBtn.addEventListener('click', function() {
            stopRecording();
        });
    }

    // ============================================
    // CHECK RECORDING STATUS
    // ============================================
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (!tabs || !tabs[0]) return;

        chrome.runtime.sendMessage({
            action: 'getRecordingStatus',
            tabId: tabs[0].id
        }, function(response) {
            if (chrome.runtime.lastError) return;

            if (response && response.isRecording) {
                isRecording = true;
                if (startRecordBtn) startRecordBtn.style.display = 'none';
                if (stopRecordBtn) stopRecordBtn.style.display = 'block';
                showStatus('🔴 Recording in progress...', 'recording');
            }
        });
    });

    console.log('🟢 Ready!');
});
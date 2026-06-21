document.addEventListener('DOMContentLoaded', function() {
    console.log('🟢 Popup loaded!');

    var statusDiv = document.getElementById('status');
    var timerDisplay = document.getElementById('timerDisplay');
    var startRecordBtn = document.getElementById('startRecord');
    var stopRecordBtn = document.getElementById('stopRecord');
    var isRecording = false;
    var timerInterval = null;
    var countdownValue = 3;

    function showStatus(message, type) {
        if (statusDiv) {
            statusDiv.textContent = message;
            statusDiv.className = 'status show';
            if (type === 'success') {
                statusDiv.className = 'status show success';
            } else if (type === 'error') {
                statusDiv.className = 'status show error';
            } else if (type === 'recording') {
                statusDiv.className = 'status show recording';
            } else if (type === 'timer') {
                statusDiv.className = 'status show timer';
            }
            if (type !== 'error' && type !== 'recording' && type !== 'timer') {
                setTimeout(function() {
                    statusDiv.className = 'status';
                }, 5000);
            }
        }
        console.log('📢 Status:', message);
    }

    function showTimer(count) {
        timerDisplay.textContent = count;
        timerDisplay.className = 'show';
        showStatus('⏱️ Recording starts in ' + count + ' seconds...', 'timer');
    }

    function hideTimer() {
        timerDisplay.className = '';
        timerDisplay.textContent = '3';
    }

    function captureFullPage(format) {
        console.log('🎯 Capturing:', format);
        showStatus('⏳ Capturing full page...', '');

        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (!tabs || tabs.length === 0) {
                showStatus('❌ No active tab found', 'error');
                return;
            }

            var tab = tabs[0];
            console.log('🎯 Tab:', tab.id);

            if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://')) {
                showStatus('❌ Cannot capture Chrome pages', 'error');
                return;
            }

            chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['content.js']
            }, function() {
                if (chrome.runtime.lastError) {
                    console.error('❌ Injection error:', chrome.runtime.lastError);
                    showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                    return;
                }

                console.log('✅ Content script injected');

                chrome.tabs.sendMessage(tab.id, {
                    action: 'captureFullPage',
                    format: format
                }, function(response) {
                    if (chrome.runtime.lastError) {
                        console.error('❌ Send error:', chrome.runtime.lastError);
                        showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                        return;
                    }

                    console.log('📨 Response:', response);

                    if (response && response.success) {
                        showStatus('✅ ' + response.message, 'success');
                    } else {
                        var errorMsg = response && response.error ? response.error : 'Unknown error';
                        showStatus('❌ ' + errorMsg, 'error');
                    }
                });
            });
        });
    }

    // ============================================
    // RECORDING FUNCTIONS WITH TIMER
    // ============================================

    function startRecordingWithTimer() {
        console.log('🎥 Starting recording with timer...');

        // Disable start button during countdown
        startRecordBtn.disabled = true;
        startRecordBtn.textContent = '⏳ Wait...';

        countdownValue = 3;
        showTimer(countdownValue);

        // Clear any existing timer
        if (timerInterval) {
            clearInterval(timerInterval);
        }

        timerInterval = setInterval(function() {
            countdownValue--;

            if (countdownValue > 0) {
                showTimer(countdownValue);
                // Play a beep sound effect (optional)
                playBeep();
            } else {
                // Timer finished - start actual recording
                clearInterval(timerInterval);
                timerInterval = null;
                hideTimer();
                startRecordBtn.disabled = false;
                startRecordBtn.textContent = '🎥 Start Recording';

                // Start the actual recording
                startRecording();
            }
        }, 1000);
    }

    // Optional: Beep sound for countdown (using Web Audio API)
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
        } catch (e) {
            // Silent fail if audio not supported
        }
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
            console.log('🎯 Recording tab:', tab.id);

            chrome.runtime.sendMessage({
                action: 'startRecording',
                tabId: tab.id
            }, function(response) {
                if (chrome.runtime.lastError) {
                    console.error('❌ Recording error:', chrome.runtime.lastError);
                    showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                    return;
                }

                if (response && response.success) {
                    isRecording = true;
                    startRecordBtn.style.display = 'none';
                    stopRecordBtn.style.display = 'block';
                    startRecordBtn.classList.add('active');
                    showStatus('🔴 Recording in progress...', 'recording');
                    console.log('✅ Recording started');
                } else {
                    var errorMsg = response && response.error ? response.error : 'Failed to start recording';
                    showStatus('❌ ' + errorMsg, 'error');
                }
            });
        });
    }

    function stopRecording() {
        console.log('⏹️ Stopping recording...');
        showStatus('⏳ Stopping recording...', '');

        // Clear any running timer
        if (timerInterval) {
            clearInterval(timerInterval);
            timerInterval = null;
            hideTimer();
            startRecordBtn.disabled = false;
            startRecordBtn.textContent = '🎥 Start Recording';
        }

        chrome.runtime.sendMessage({
            action: 'stopRecording'
        }, function(response) {
            if (chrome.runtime.lastError) {
                console.error('❌ Stop error:', chrome.runtime.lastError);
                showStatus('❌ ' + chrome.runtime.lastError.message, 'error');
                return;
            }

            isRecording = false;
            startRecordBtn.style.display = 'block';
            stopRecordBtn.style.display = 'none';
            startRecordBtn.classList.remove('active');

            if (response && response.success) {
                showStatus('✅ ' + response.message, 'success');
            } else {
                var errorMsg = response && response.error ? response.error : 'Recording stopped';
                showStatus('✅ ' + errorMsg, 'success');
            }
            console.log('✅ Recording stopped');
        });
    }

    // ============================================
    // EVENT LISTENERS
    // ============================================

    document.getElementById('captureImage').addEventListener('click', function() {
        if (isRecording) {
            showStatus('⚠️ Please stop recording first', 'error');
            return;
        }
        captureFullPage('image');
    });

    document.getElementById('capturePDF').addEventListener('click', function() {
        if (isRecording) {
            showStatus('⚠️ Please stop recording first', 'error');
            return;
        }
        captureFullPage('pdf');
    });

    startRecordBtn.addEventListener('click', function() {
        // Don't start if already recording
        if (isRecording) {
            showStatus('⚠️ Already recording!', 'error');
            return;
        }
        startRecordingWithTimer();
    });

    stopRecordBtn.addEventListener('click', function() {
        stopRecording();
    });

    // Check if recording is already active
    chrome.runtime.sendMessage({ action: 'getRecordingStatus' }, function(response) {
        if (response && response.isRecording) {
            isRecording = true;
            startRecordBtn.style.display = 'none';
            stopRecordBtn.style.display = 'block';
            startRecordBtn.classList.add('active');
            showStatus('🔴 Recording in progress...', 'recording');
        }
    });

    console.log('🟢 Ready!');
});
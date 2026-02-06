const fetchBtn = document.getElementById('fetch-btn');
const copyBtn = document.getElementById('copy-btn');
const urlInput = document.getElementById('yt-url');
const statusEl = document.getElementById('status');
const resultsEl = document.getElementById('results');
const fullTextEl = document.getElementById('full-text');
const segmentsEl = document.getElementById('segments');

function setStatus(message, type = '') {
  statusEl.textContent = message;
  statusEl.className = `status ${type}`.trim();
}

function renderSegments(segments) {
  segmentsEl.innerHTML = '';

  segments.forEach((segment) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="timestamp">${segment.timestamp}</span><span>${segment.text}</span>`;
    segmentsEl.appendChild(li);
  });
}

fetchBtn.addEventListener('click', async () => {
  const url = urlInput.value.trim();

  if (!url) {
    setStatus('Введите ссылку на видео.', 'error');
    return;
  }

  setStatus('Получаем транскрипцию...');
  fetchBtn.disabled = true;

  try {
    const response = await fetch('/api/transcript', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ url })
    });

    const data = await response.json();

    if (!response.ok) {
      setStatus(data.error || 'Ошибка получения данных.', 'error');
      resultsEl.classList.add('hidden');
      return;
    }

    fullTextEl.value = data.fullText;
    renderSegments(data.segments);
    resultsEl.classList.remove('hidden');
    setStatus(`Готово! Видео ID: ${data.videoId}`, 'success');
  } catch (_error) {
    setStatus('Сервер недоступен. Попробуйте позже.', 'error');
    resultsEl.classList.add('hidden');
  } finally {
    fetchBtn.disabled = false;
  }
});

copyBtn.addEventListener('click', async () => {
  if (!fullTextEl.value.trim()) {
    setStatus('Нет текста для копирования.', 'error');
    return;
  }

  try {
    await navigator.clipboard.writeText(fullTextEl.value);
    setStatus('Текст скопирован в буфер обмена.', 'success');
  } catch (_error) {
    setStatus('Не удалось скопировать текст.', 'error');
  }
});

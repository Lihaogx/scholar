const version = document.querySelector('#version');
const update = document.querySelector('#update');
const status = document.querySelector('#status');

function formatTime(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function renderLastCheck(lastCheck) {
  if (!lastCheck) {
    status.textContent = '使用本地离线 JIF 库';
    return;
  }
  const time = formatTime(lastCheck.at);
  const when = time ? time + ' · ' : '';
  if (lastCheck.ok) {
    status.textContent = when + 'IF ' + lastCheck.year + ' ' + (lastCheck.updated ? '已更新' : '已是最新');
  } else {
    status.textContent = when + '上次检查失败' + (lastCheck.error ? '（' + lastCheck.error + '）' : '，仍在使用本地库');
  }
}

async function loadStatus() {
  try {
    const info = await chrome.runtime.sendMessage({ type: 'getStatus' });
    if (info?.ok) {
      version.textContent = info.version || ('IF ' + info.year);
      renderLastCheck(info.lastCheck);
    }
  } catch {
    status.textContent = '使用本地离线 JIF 库';
  }
}

update.addEventListener('click', async () => {
  update.disabled = true;
  status.textContent = '正在检查 JIF 更新…';
  try {
    const result = await chrome.runtime.sendMessage({ type: 'updateCatalog' });
    if (!result?.ok) {
      status.textContent = '更新失败' + (result?.error ? '：' + result.error : '，仍在使用本地库。');
      return;
    }
    if (result.version) version.textContent = result.version;
    status.textContent = 'IF ' + result.year + ' ' + (result.updated ? '已更新' : '已是最新');
  } catch {
    status.textContent = '更新失败，仍在使用本地库。';
  } finally {
    update.disabled = false;
  }
});

void loadStatus();

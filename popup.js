const update = document.querySelector('#update');
const status = document.querySelector('#status');

update.addEventListener('click', async () => {
  update.disabled = true;
  status.textContent = '正在检查更新…';
  try {
    const result = await chrome.runtime.sendMessage({ type: 'updateCatalog' });
    if (!result?.ok) throw new Error('Catalog update failed');
    status.textContent = 'IF ' + result.year + ' ' + (result.updated ? '已更新' : '已是最新');
  } catch {
    status.textContent = '更新失败，仍在使用本地库。';
  } finally {
    update.disabled = false;
  }
});

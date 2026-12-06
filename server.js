const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mineflayer = require('mineflayer');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e7 });

app.use(express.static(path.join(__dirname, 'public')));

const activeBots = {};
const autoMessageTimers = {};

function sendStatus(botId, status, logMessage = null) {
  io.emit('bot_update', { botId, status, logMessage });
}

function clearTimers(botId) {
  if (autoMessageTimers[botId]) {
    autoMessageTimers[botId].forEach(timer => clearInterval(timer));
    delete autoMessageTimers[botId];
  }
}

function startBot(config) {
  const { id, name, ip, port, version, autoMessages } = config;
  stopBot(id, false);

  if (!ip) {
    sendStatus(id, 'غير متصل', '❌ خطأ: يرجى كتابة IP السيرفر أولاً في الإعدادات.');
    return;
  }

  sendStatus(id, 'يحاول الاتصال', `⏳ جاري الاتصال بالسيرفر ${ip}:${port || 25565} (الإصدار: ${version || 'تلقائي'})...`);

  try {
    const botOptions = {
      host: ip.trim(),
      port: parseInt(port) || 25565,
      username: (name || 'AFK_BOT').replace(/\s+/g, '_'),
      auth: 'offline'
    };

    if (version && version.trim() !== '') {
      botOptions.version = version.trim();
    }

    const bot = mineflayer.createBot(botOptions);
    activeBots[id] = bot;

    bot.once('spawn', () => {
      sendStatus(id, 'متصل', `✅ دخل البوت (${botOptions.username}) إلى السيرفر بنجاح!`);
      clearTimers(id);
      autoMessageTimers[id] = [];
      if (Array.isArray(autoMessages)) {
        autoMessages.forEach(msgObj => {
          const sec = parseInt(msgObj.interval);
          if (msgObj.text && sec > 0) {
            const timer = setInterval(() => {
              if (activeBots[id] && activeBots[id].entity) {
                activeBots[id].chat(msgObj.text);
                sendStatus(id, 'متصل', `🤖 [رسالة تلقائية]: ${msgObj.text}`);
              }
            }, sec * 1000);
            autoMessageTimers[id].push(timer);
          }
        });
      }
    });

    bot.on('kicked', (reason) => {
      let reasonText = typeof reason === 'string' ? reason : JSON.stringify(reason);
      sendStatus(id, 'غير متصل', `⚠️ تم طرد البوت من السيرفر: ${reasonText}`);
      clearTimers(id);
      delete activeBots[id];
    });

    bot.on('error', (err) => {
      sendStatus(id, 'غير متصل', `❌ فشل الاتصال: ${err.message}`);
      clearTimers(id);
      delete activeBots[id];
    });

    bot.on('end', (reason) => {
      if (activeBots[id]) {
        sendStatus(id, 'اعادة الاتصال', `🔄 انقطع الاتصال (${reason})، جاري محاولة إعادة الاتصال خلال 5 ثوانٍ...`);
        clearTimers(id);
        delete activeBots[id];
        setTimeout(() => {
          startBot(config);
        }, 5000);
      }
    });

  } catch (error) {
    sendStatus(id, 'غير متصل', `❌ خطأ في التشغيل: ${error.message}`);
  }
}

function stopBot(id, emitUpdate = true) {
  clearTimers(id);
  if (activeBots[id]) {
    const bot = activeBots[id];
    delete activeBots[id];
    try {
      bot.quit();
    } catch (e) {}
  }
  if (emitUpdate) {
    sendStatus(id, 'غير متصل', '🛑 تم إيقاف البوت يدوياً.');
  }
}

io.on('connection', (socket) => {
  socket.on('start_bot', (config) => {
    startBot(config);
  });

  socket.on('stop_bot', (botId) => {
    stopBot(botId, true);
  });

  socket.on('send_chat', ({ botId, message }) => {
    const bot = activeBots[botId];
    if (bot && bot.entity) {
      bot.chat(message);
      sendStatus(botId, 'متصل', `💬 [أنت]: ${message}`);
    } else {
      sendStatus(botId, 'غير متصل', '⚠️ لا يمكن إرسال الرسالة، البوت غير متصل حالياً.');
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

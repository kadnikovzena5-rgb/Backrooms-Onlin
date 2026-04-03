const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Раздаём статику
app.use(express.static('public'));

// Все активные игроки
const players = new Map();
let nextId = 1;

// Генерация имени
const names = ['Сталкер', 'Беглец', 'Тень', 'Призрак', 'Агент', 'Хранитель', 'Скиталец', 'Изгой'];

wss.on('connection', (ws) => {
    const playerId = nextId++;
    const playerName = `${names[Math.floor(Math.random() * names.length)]}_${playerId}`;
    
    console.log(`✅ Игрок ${playerName} (${playerId}) подключился. Всего: ${players.size + 1}`);
    
    // Отправляем новому игроку его ID и список всех
    ws.send(JSON.stringify({
        type: 'init',
        playerId: playerId,
        playerName: playerName,
        existingPlayers: Array.from(players.entries()).map(([id, p]) => ({
            id: id,
            name: p.name,
            x: p.x, z: p.z, y: p.y,
            rotation: p.rotation,
            tapes: p.tapes
        }))
    }));
    
    // Добавляем игрока
    players.set(playerId, {
        name: playerName,
        x: 0, z: 0, y: 1.62,
        rotation: 0,
        health: 100,
        tapes: 0,
        lastUpdate: Date.now()
    });
    
    // Оповещаем всех остальных о новом игроке
    broadcast({
        type: 'playerJoin',
        playerId: playerId,
        playerName: playerName,
        x: 0, z: 0, y: 1.62
    }, ws);
    
    // Отправляем обновлённый список всем
    broadcastPlayerList();
    
    // Обработка сообщений
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            
            switch(data.type) {
                case 'move':
                    const player = players.get(playerId);
                    if (player) {
                        player.x = data.x;
                        player.z = data.z;
                        player.y = data.y;
                        player.rotation = data.rotation;
                        player.lastUpdate = Date.now();
                        
                        // Рассылаем движение всем кроме отправителя
                        broadcast({
                            type: 'playerMove',
                            playerId: playerId,
                            x: data.x, z: data.z, y: data.y,
                            rotation: data.rotation
                        }, ws);
                    }
                    break;
                    
                case 'collectTape':
                    const p = players.get(playerId);
                    if (p) {
                        p.tapes = (p.tapes || 0) + 1;
                        broadcast({
                            type: 'tapeUpdate',
                            playerId: playerId,
                            tapes: p.tapes
                        });
                        broadcastPlayerList();
                    }
                    break;
                    
                case 'damage':
                    const target = players.get(playerId);
                    if (target) {
                        target.health = Math.max(0, target.health - data.amount);
                        broadcast({
                            type: 'healthUpdate',
                            playerId: playerId,
                            health: target.health
                        });
                        if (target.health <= 0) {
                            broadcast({
                                type: 'playerDeath',
                                playerId: playerId,
                                playerName: target.name
                            });
                        }
                        broadcastPlayerList();
                    }
                    break;
                    
                case 'chat':
                    const sender = players.get(playerId);
                    if (sender && data.message) {
                        broadcast({
                            type: 'chat',
                            playerId: playerId,
                            playerName: sender.name,
                            message: data.message.substring(0, 100)
                        });
                    }
                    break;
                    
                case 'syncRequest':
                    // Полная синхронизация для нового игрока
                    ws.send(JSON.stringify({
                        type: 'fullSync',
                        players: Array.from(players.entries()).map(([id, p]) => ({
                            id, name: p.name, x: p.x, z: p.z, y: p.y,
                            rotation: p.rotation, health: p.health, tapes: p.tapes
                        }))
                    }));
                    break;
            }
        } catch (err) {
            console.error('Ошибка обработки:', err);
        }
    });
    
    // Отключение
    ws.on('close', () => {
        console.log(`❌ Игрок ${playerName} (${playerId}) отключился`);
        players.delete(playerId);
        broadcast({
            type: 'playerLeave',
            playerId: playerId
        });
        broadcastPlayerList();
    });
});

// Рассылка всем
function broadcast(data, excludeWs = null) {
    wss.clients.forEach((client) => {
        if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(data));
        }
    });
}

// Рассылка списка игроков
function broadcastPlayerList() {
    const list = Array.from(players.entries()).map(([id, p]) => ({
        id, name: p.name, tapes: p.tapes, health: p.health
    }));
    broadcast({ type: 'playerList', players: list });
}

// Пинг для поддержания соединения
setInterval(() => {
    broadcast({ type: 'ping', time: Date.now() });
}, 30000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`
    ╔═══════════════════════════════════════╗
    ║   🔴 BACKROOMS MULTIPLAYER 🔴         ║
    ║   Сервер запущен на порту ${PORT}       ║
    ║   WebSocket: ws://localhost:${PORT}    ║
    ╚═══════════════════════════════════════╝
    `);
});
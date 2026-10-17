const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const config = require('./config');
const { redis } = require('./redis');
const { verifyToken } = require('./auth');

let io;

// A browser keeps its WebSocket open to ONE api replica, but the verdict is produced by
// a worker. The Redis adapter (API side) + Redis emitter (worker side) fan events out
// through Redis pub/sub so every replica can deliver them to its own sockets.
function attach(httpServer) {
  io = new Server(httpServer, { path: '/socket.io' });

  const pub = redis.duplicate();
  const sub = redis.duplicate();
  io.adapter(createAdapter(pub, sub));

  io.use((socket, next) => {
    socket.user = verifyToken(socket.handshake.auth?.token || '');
    next();
  });

  io.on('connection', (socket) => {
    if (socket.user) socket.join(`user:${socket.user.id}`);
    socket.emit('hello', { servedBy: config.instanceId });
  });

  return io;
}

const getIO = () => io;

module.exports = { attach, getIO };

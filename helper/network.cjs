const dgram = require('node:dgram');
const net = require('node:net');

const HERE = /^(localhost|.*\.localhost|127(\.\d+){3}|::1|::ffff:127(\.\d+){3}|0\.0\.0\.0|::)$/i;

/** Tests may talk to this machine. Any other host must be in the settings. */
module.exports = function guardNetwork(allowed) {
  const { connect } = net.Socket.prototype;
  const { listen } = net.Server.prototype;
  const { send, connect: connectUdp } = dgram.Socket.prototype;
  const open = (host) =>
    !host || allowed.includes('*') || allowed.includes(host) || HERE.test(host);
  const refusal = (host) =>
    Object.assign(
      new Error(
        `bloodwork blocked a connection to ${host}. To allow it, add it to "network" in bloodwork.json`
      ),
      { code: 'ECONNREFUSED', host }
    );

  net.Socket.prototype.connect = function guarded(...args) {
    const [first, second] = Array.isArray(args[0]) ? args[0] : args;
    const target =
      first !== null && typeof first === 'object'
        ? first
        : { host: typeof second === 'string' ? second : undefined };
    if (target.path || open(target.host)) {
      return connect.apply(this, args);
    }
    process.nextTick(() => this.destroy(refusal(target.host)));
    return this;
  };
  dgram.Socket.prototype.send = function guarded(...args) {
    const host = args.slice(1).find((arg) => typeof arg === 'string');
    if (!open(host)) {
      throw refusal(host);
    }
    return send.apply(this, args);
  };
  dgram.Socket.prototype.connect = function guarded(port, host, ...rest) {
    if (typeof host === 'string' && !open(host)) {
      throw refusal(host);
    }
    return connectUdp.call(this, port, host, ...rest);
  };

  /** Port 0 on every address can hand out a port that another program already uses on 127.0.0.1. */
  net.Server.prototype.listen = function onThisMachine(port, ...rest) {
    return listen.call(
      this,
      port === 0 && typeof rest[0] !== 'string'
        ? net._createServerHandle('127.0.0.1', 0, 4)
        : port,
      ...rest
    );
  };
};

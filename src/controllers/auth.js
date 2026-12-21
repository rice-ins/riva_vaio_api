const authService = require('../services/auth');
const { ok } = require('./respond');

const login = async (req, res) => ok(res, await authService.login(req.body));

const verify = (req, res) => ok(res, { valid: true });

const me = (req, res) => ok(res, authService.profile(req.admin));

module.exports = { login, verify, me };

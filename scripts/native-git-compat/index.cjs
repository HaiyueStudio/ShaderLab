// NativeScript 9.1 calls require('simple-git').default(dir). Version 4 only exports simpleGit.
const git = require('simple-git-v4');
module.exports = { ...git, default: git.simpleGit };

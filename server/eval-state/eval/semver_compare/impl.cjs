'use strict';

// Regex for valid semver (no leading zeros allowed in numeric parts)
var SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([^+]*))?(?:\+(.*))?$/;

function isNumericIdentifier(str) {
  return /^\d+$/.test(str);
}

function hasLeadingZero(str) {
  return str.length > 1 && str[0] === '0';
}

function validateNumericPart(part, name) {
  if (hasLeadingZero(part)) {
    throw new Error('Invalid semantic version');
  }
}

function parsePrerelease(prereleaseStr) {
  if (prereleaseStr === '') {
    throw new Error('Invalid semantic version');
  }
  return prereleaseStr.split('.');
}

function parse(version) {
  if (typeof version !== 'string') {
    throw new Error('version must be a string');
  }
  var m = SEMVER_RE.exec(version);
  if (!m) {
    throw new Error('Invalid semantic version: ' + version);
  }
  var major = m[1], minor = m[2], patch = m[3], prereleaseStr = m[4];

  // Validate no leading zeros in major, minor, patch
  validateNumericPart(major, 'major');
  validateNumericPart(minor, 'minor');
  validateNumericPart(patch, 'patch');

  var prerelease = [];
  if (prereleaseStr !== undefined) {
    prerelease = parsePrerelease(prereleaseStr);
    // Validate prerelease identifiers
    for (var i = 0; i < prerelease.length; i++) {
      var id = prerelease[i];
      if (isNumericIdentifier(id)) {
        validateNumericPart(id, 'prerelease');
      }
    }
  }

  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    prerelease: prerelease
  };
}

function compareIdentifiers(a, b) {
  var aNum = isNumericIdentifier(a);
  var bNum = isNumericIdentifier(b);

  if (aNum && bNum) {
    // Both numeric: compare numerically
    var na = Number(a), nb = Number(b);
    if (na < nb) return -1;
    if (na > nb) return 1;
    return 0;
  } else if (aNum && !bNum) {
    // Numeric < alpha
    return -1;
  } else if (!aNum && bNum) {
    // Alpha > numeric
    return 1;
  } else {
    // Both alpha: compare lexicographically
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }
}

function comparePrerelease(a, b) {
  var maxLen = Math.max(a.length, b.length);
  for (var i = 0; i < maxLen; i++) {
    if (i >= a.length) return -1; // a has fewer identifiers, a < b
    if (i >= b.length) return 1;  // b has fewer identifiers, a > b
    var cmp = compareIdentifiers(a[i], b[i]);
    if (cmp !== 0) return cmp;
  }
  return 0;
}

function compareVersions(a, b) {
  var pa = parse(a);
  var pb = parse(b);

  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;

  // Release version > prerelease version
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;  // a is release, b is prerelease
  if (pb.prerelease.length === 0) return -1; // b is release, a is prerelease

  // Both are prerelease: compare prerelease identifiers
  return comparePrerelease(pa.prerelease, pb.prerelease);
}

module.exports = { compareVersions: compareVersions };
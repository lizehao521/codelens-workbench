function verifyCitation(claim, evidence) {
  if (!claim || !evidence) return { consistent: false, reason: 'no_evidence' };
  if (claim.path !== evidence.path) return { consistent: false, reason: 'path_mismatch' };
  
  if (claim.value !== undefined && claim.value !== evidence.value) {
    // Check for percentage vs decimal equivalence (e.g., "75%" === "0.75")
    var claimVal = claim.value, evidenceVal = evidence.value;
    if (typeof claimVal === 'string' && typeof evidenceVal === 'string') {
      // Try percentage equivalence
      var claimPercent = claimVal.match(/^([\d.]+)%$/);
      var evidencePercent = evidenceVal.match(/^([\d.]+)%$/);
      if (claimPercent && !evidencePercent) {
        var claimNum = parseFloat(claimPercent[1]) / 100;
        if (parseFloat(evidenceVal) === claimNum) {
          // Equivalent
        } else {
          return { consistent: false, reason: 'value_mismatch' };
        }
      } else if (!claimPercent && evidencePercent) {
        var evidenceNum = parseFloat(evidencePercent[1]) / 100;
        if (parseFloat(claimVal) === evidenceNum) {
          // Equivalent
        } else {
          return { consistent: false, reason: 'value_mismatch' };
        }
      } else {
        return { consistent: false, reason: 'value_mismatch' };
      }
    } else {
      return { consistent: false, reason: 'value_mismatch' };
    }
  }
  
  if (claim.line !== undefined && claim.line !== evidence.line) {
    return { consistent: false, reason: 'line_mismatch' };
  }
  return { consistent: true, reason: 'ok' };
}
module.exports = { verifyCitation: verifyCitation };
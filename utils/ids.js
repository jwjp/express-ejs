// MySQL may return BIGINT as a string and INT as a number. Ownership checks
// must not use !== across those two types.
const sameId = (left, right) => {
  if (left === null || left === undefined || right === null || right === undefined) {
    return false;
  }
  return String(left) === String(right);
};

export { sameId };

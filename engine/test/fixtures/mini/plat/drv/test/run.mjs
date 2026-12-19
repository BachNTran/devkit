// Fixture "test executable": prints DEVKIT-TC lines. Create test/FAIL to make DRV-TC-002 fail.
import fs from "node:fs";
console.log("running 2 cases");
console.log("DEVKIT-TC DRV-TC-001 PASS");
console.log(`DEVKIT-TC DRV-TC-002 ${fs.existsSync("test/FAIL") ? "FAIL" : "PASS"}`);

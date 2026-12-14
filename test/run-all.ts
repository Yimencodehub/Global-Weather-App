import { runUnitTests } from './unit.test';
import { runIntegrationTests } from './integration.test';
import { runSecurityTests } from './security.test';
import { runSystemTests } from './system.test';

async function main() {
  console.log('================================================================');
  console.log('  IMSS WeatherNow Enterprise — Comprehensive Verification Suite');
  console.log('================================================================');

  const startTime = Date.now();

  const unitResults = runUnitTests();
  const integrationResults = await runIntegrationTests();
  const securityResults = runSecurityTests();
  const systemResults = runSystemTests();

  const totalTests =
    unitResults.total +
    integrationResults.total +
    securityResults.total +
    systemResults.total;

  const totalPassed =
    unitResults.passed +
    integrationResults.passed +
    securityResults.passed +
    systemResults.passed;

  const totalFailed =
    unitResults.failed +
    integrationResults.failed +
    securityResults.failed +
    systemResults.failed;

  const durationMs = Date.now() - startTime;

  console.log('\n================================================================');
  console.log('  TEST SUMMARY REPORT');
  console.log('================================================================');
  console.log(`  Unit Tests:        ${unitResults.passed} passed / ${unitResults.total} total`);
  console.log(`  Integration Tests: ${integrationResults.passed} passed / ${integrationResults.total} total`);
  console.log(`  Security Tests:    ${securityResults.passed} passed / ${securityResults.total} total`);
  console.log(`  System/UAT Tests:  ${systemResults.passed} passed / ${systemResults.total} total`);
  console.log('----------------------------------------------------------------');
  console.log(`  TOTAL:             ${totalPassed} PASSED, ${totalFailed} FAILED (in ${durationMs}ms)`);
  console.log('================================================================');

  if (totalFailed > 0) {
    console.error(`\n❌ VERIFICATION FAILED: ${totalFailed} test(s) failed.`);
    process.exit(1);
  } else {
    console.log('\n✨ ALL TESTS PASSED! Project is 100% production and deployment ready.');
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('Fatal test runner exception:', err);
  process.exit(1);
});

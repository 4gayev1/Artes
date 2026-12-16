#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

function createProject(createYes, noDeps) {
  const projectDir = path.join(process.cwd(), "artes");
  const srcDir = path.join(projectDir, "tests");

  [
    projectDir,
    path.join(srcDir, "features"),
    path.join(srcDir, "POMs"),
    path.join(srcDir, "steps"),
    path.join(projectDir, ".vscode"),
  ].forEach((dir) => fs.mkdirSync(dir, { recursive: true }));

  console.log("🚀 Initializing project...");
  execSync(`npm init ${createYes ? "-y" : ""}`, {
    cwd: projectDir,
    stdio: "inherit",
  });

  if (!noDeps) {
    execSync("npm i artes@latest", { cwd: projectDir, stdio: "inherit" });
    console.log("📦 Setting up browsers...");
    execSync("npx playwright install", { cwd: projectDir, stdio: "inherit" });
  }

  const packageJsonPath = path.join(projectDir, "package.json");
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8"));

  if (packageJson.type) {
    delete packageJson.type;
  }

  packageJson.scripts = {
    test: "npx artes",
    testWithReport: "npx artes -r",
  };

  packageJson.dependencies = {
    artes: "latest"
  };

  fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));

  const config = `module.exports = {
    // Configuration options:
    // headless: false,              // Set to true for headless browser mode
    // env: "",                      // string - Environment name for tests
    // variables: {}                 // object - Variables for tests
    // testPercentage: 0,            // number - Minimum success rate percentage(Default: 0)
    // baseURL: "",                  // string - Base URL for API tests
    // paths: [],                    // string[] - Paths to feature files
    // steps: "",                    // string - Step definitions files
    // pomPath: "",                  // string - Path to POM files
    // ai: {
    //   ai: false,                  // boolean - Enable AI-generated bug reports and test summaries
    //   url: "",                    // string  - Local AI endpoint URL (e.g., Ollama, LM Studio). Overrides model/key when set
    //   model: "gemini 2.5 flash",  // string  - AI model to use (e.g., "gpt-4o", "gemini 2.5 flash", "claude sonnet", "mistral large")
    //   key: "",                    // string  - API key for the selected AI provider
    //   language: "English",        // string  - Language for generated reports (e.g., "English", "Azerbaijani"),
    //   maxTokens: 4000,            // number  - Maximum tokens for AI-generated reports (default: 4000)
    //   maxReports: 10,             // number  - Maximum number of AI reports to generate per test run
    // },
    // timeout : 0,                  // number - Test timeout in seconds
    // slowMo: 0,                    // number - Slow down test execution (Default: 0 seconds)
    // parallel: 0,                  // number - Number of parallel workers
    // report: true,                 // boolean - Generate report
    // zip: false,                   // boolean - Generate zip of report
    // uploadReport: false,          // boolean - Upload report to Artes Reporting System
    // reporterURL: "",              // string  - URL of the Artes Reporting System
    // live: false,                  // boolean - Stream results to the reporting system while tests run (needs reporterURL)
    // projectName: "Artes Report",  // string  - Name of the project in the Artes Reporting System
    // projectType: "Artes",         // string  - Type/category of the project (e.g., UI, API)
    // reportPath: "./report.zip",   // string  - Path to the report zip file to be uploaded
    // logo: "",                     // string - Custom logo for the report sidebar. Accepts an absolute path, a relative path, or a direct image URL
    // brandName: "",                // string - Brand name displayed next to the logo in the report sidebar
    // reportName: "Artes Report",   // string - Report name displayed on the summary widget and in the Artes Reporting System
    // reportSuccess: false,         // boolean - Add screenshots and video records to report also for success test cases
    // trace: false,                 // boolean - Enable tracing
    // reportWithTrace: false,       // boolean - Include trace in report
    // format: [],                   // string[] - Formatter names/paths
    // formatOptions: {},            // object - Formatter options    
    // retry: 0,                     // number - Retry attempts for failing tests
    // tags: "",                     // string - Tag expression to filter scenarios
    // backtrace: false,             // boolean - Show full backtrace for errors
    // dryRun: false,                // boolean - Prepare test run without execution
    // browser: "chrome",            // "chrome", "firefox", "webkit"
    // offline: false,               // boolean - Run browser in offline mode
    // device: "",                   // string - Emulate specific device (e.g., "iPhone 13", for more devices look at the documentation)
    // width: 1280,                  // number - Browser width
    // height: 720,                  // number - Browser height
    // maximizeScreen: true          // boolean - Maximize browser window
    // forceExit: false,             // boolean - Force process.exit() after tests
    // failFast: false,              // boolean - Stop on first test failure
    // import: [],                   // string[] - Support code paths
    // language: "en",               // string - Default feature file language
    // loader: [],                   // string[] - Module loader specifications
    // name: [],                     // string[] - Run scenarios matching regex
    // order: "defined",             // string - Run order (defined/random)
    // publish: false,               // boolean - Publish to cucumber.io
    // requireModule: [],            // string[] - Transpilation module names
    // retryTagFilter: "",           // string - Tag expression for retries
    // strict: true,                 // boolean - Fail on pending steps
    // worldParameters: {}           // object - World constructor parameters
};
`;

  const featureContent = `Feature: Shopping on SauceDemo 🛒

        Background: Login on SauceDemo
            Given User is on home page of SauceDemo
              And User types "standard_user" in "username_input"
              And User types "secret_sauce" in "password_input"
              And User clicks "#login-button"

        Scenario Outline: Success Shopping
              And User expects to be in "https://www.saucedemo.com/inventory.html" page
              And User clicks "product_title"
              And User clicks "add_to_cart_button"
              And User clicks "cart_button"
             Then User expects "item_price" should have "$29.99" text

        Scenario Outline: Failed Shopping
              And User expects to be in "https://www.saucedemo.com/inventory.html" page
              And User clicks "product_title"
              And User clicks "add_to_cart_button"
              And User clicks "cart_button"
             Then User expects "item_price" should not have "$29.99" text

`;

  const pomContent = JSON.stringify(
    {
      username_input: { selector: "#user-name" },
      password_input: "#password",
      login_button: "#login-button",
      product_title:
        "xpath=/html/body/div/div/div/div[2]/div/div/div/div[1]/div[2]/div[1]/a/div",
      add_to_cart_button: "#add-to-cart",
      cart_button: ".shopping_cart_link",
      item_price: ".inventory_item_price",
    },
    null,
    2,
  );

  const stepsContent = `
const {Given,context} = require("artes");

// Example step definition
Given("User is on home page of SauceDemo", async () => {
await context.page.goto("https://www.saucedemo.com/");
});
`;

  const hooksContent = `
export function BeforeStep() {
  // hook for before each step
}

export function Before() {
  // hook for before each test
}

export function BeforeAll() {
  // hook for before all tests
}

export function AfterStep() {
  // hook for after each step
}

export function After() {
  // hook for after each test
}

export function AfterAll() {
  // hook for after all tests
}
`;

  const vsCodeExtension = JSON.stringify({
    recommendations: ["CucumberOpen.cucumber-official"],
  });

  const vsCodeSettings = JSON.stringify({
    "cucumber.glue": [
      "tests/steps/*.{ts,js}",
      "node_modules/artes/src/stepDefinitions/*.{ts,js}",
    ],
    "cucumber.features": ["tests/features/**/*.feature"],
    "cucumberautocomplete.syncfeatures": true,
    "cucumberautocomplete.strictGherkinCompletion": true,
  });

  console.log("📂 Creating project files...");

  fs.writeFileSync(path.join(projectDir, "artes.config.js"), config, "utf-8");
  fs.writeFileSync(
    path.join(srcDir, "features", "example.feature"),
    featureContent,
  );
  fs.writeFileSync(path.join(srcDir, "POMs", "example.pom.json"), pomContent);
  fs.writeFileSync(path.join(srcDir, "steps", "common.steps.js"), stepsContent);
  fs.writeFileSync(path.join(srcDir, "steps", "hooks.js"), hooksContent);

  fs.writeFileSync(
    path.join(projectDir, ".vscode", "settings.json"),
    vsCodeSettings,
  );

  fs.writeFileSync(
    path.join(projectDir, ".vscode", "extensions.json"),
    vsCodeExtension,
  );

  console.log(`✨ Project created successfully in ${projectDir}!`);
  console.log("Happy Testing 🎉");
}

module.exports = {
  createProject,
};

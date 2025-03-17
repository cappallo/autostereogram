# Autostereogram Generator

This is a React TypeScript application that generates autostereograms (also known as "Magic Eye" images). The app creates images with a hidden 3D square that appears when viewed with the proper eye focus.

## What are Autostereograms?

Autostereograms are 2D images that create a 3D effect when viewed with the proper eye technique. They were popularized in the 1990s as "Magic Eye" puzzles. The illusion works by creating repeating patterns that, when viewed with a specific eye focus, cause the brain to perceive depth.

## Features

- Generate autostereograms with a hidden 3D square
- Adjust depth of the 3D effect
- Control size of the hidden square
- Modify pattern separation
- Change random seed for different patterns
- Responsive design

## How to View the 3D Effect

1. **The Wall-Eyed Method (Most Common)**:

   - Focus your eyes as if looking at a distant object beyond the screen
   - The image will appear blurry at first
   - Wait for your eyes to adjust until you see the 3D effect
   - The square should appear to pop out or sink in

2. **The Cross-Eyed Method**:
   - Gently cross your eyes while looking at the image
   - Try to merge the repeating patterns
   - When successful, the hidden square will be visible

Tips:

- Sit at a comfortable distance from the screen
- If you wear glasses, keep them on
- Be patient - it may take practice to see the effect
- Adjust the depth and separation controls if you're having difficulty

## Implementation Details

The autostereogram is generated using the following algorithm:

1. Create a depth map with a square in the middle
2. Generate a random pattern for the first slice of the image
3. For each row, copy the random pattern to the first few pixels
4. For each subsequent pixel, determine which previous pixel to copy based on the depth map
5. This creates a repeating pattern that, when viewed correctly, reveals the 3D shape

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in the browser.

### `npm test`

Launches the test runner in the interactive watch mode.

### `npm run build`

Builds the app for production to the `build` folder.

## Created With

- React
- TypeScript
- HTML Canvas API

## License

This project is open source and available under the [MIT License](LICENSE).

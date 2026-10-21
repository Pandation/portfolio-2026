// Horloge partagée par les shaders de la scène (ciel, façades…), mise à jour
// une fois par frame par <World>.
export const timeUniform = { value: 0 };

// Angle couvert par un pixel (radians) : sert à l'anticrénelage des shaders.
export const pixelAngle = { value: 0.001 };

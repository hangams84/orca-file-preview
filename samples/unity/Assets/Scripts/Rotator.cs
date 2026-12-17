using UnityEngine;

namespace Demo
{
    /// <summary>Spins the object around an axis.</summary>
    public class Rotator : MonoBehaviour
    {
        public float degreesPerSecond = 45f;
        public Vector3 axis = Vector3.up;
        public string label = "";

        void Update() => transform.Rotate(axis, degreesPerSecond * Time.deltaTime);
    }
}
